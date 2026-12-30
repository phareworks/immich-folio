# Deployment

Operational detail for running Immich Folio: what the setup wizard writes, the
Docker options beyond the basic Compose recipe, and what happens when Immich
goes away.

For the quick path (clone, `npm run dev`, open `/install`) see the
[README](../README.md#quick-start). For the Immich side, see [Immich setup](immich-setup.md).

**Contents:**

- [First-Run Setup](#first-run-setup)
- [What the Setup Wizard Writes](#what-the-setup-wizard-writes)
- [Environment Variables Always Win](#environment-variables-always-win)
- [Environment Variables](#environment-variables)
- [Docker Compose](#docker-compose)
- [Standalone Docker](#standalone-docker)
- [Health Check](#health-check)
- [Config Doctor](#config-doctor)
- [Behaviour when Immich is Unreachable](#behaviour-when-immich-is-unreachable)
- [Reverse Proxy](#reverse-proxy)
- [Reverse-Proxy Admin Authentication](#reverse-proxy-admin-authentication)
- [CDN Mode](#cdn-mode)
- [Persistent Image Cache](#persistent-image-cache)
- [Demo Mode](#demo-mode)
- [Edits made in Immich](#edits-made-in-immich)
- [Colour Profiles](#colour-profiles)

## First-Run Setup

A deployment with no `gallery.yaml` and no Immich credentials serves a setup
screen. The wizard at **`/install`** fills both in from the browser: it connects
to Immich, lets you pick albums (optional — you can add them later in `/admin`),
and names the site. Nothing is written until your credentials have been verified
against your Immich server, so a typo cannot leave you with an "installed" site
that loads no photos.

**The wizard is gated by a one-time token** printed to the server log on first
access, because a fresh deployment is reachable before it has any configuration —
and without the gate, whoever finds the URL first could configure it:

```
══════════════════════════════════════════════════════
  Immich Folio — First-run setup token
══════════════════════════════════════════════════════
  Token:  PTmUKFIdce2DwuqBG71RAExH7tVxceXX
```

Read it from your container logs (`docker logs immich-folio`, or
`docker compose logs lightbox` — `immich-folio` is the container name, `lightbox`
the service) and append it to the URL:

```
http://your-site/install?token=PTmUKFIdce2DwuqBG71RAExH7tVxceXX
```

The token is stored in `content/.setup-token` (mode `0600`) so it survives a
restart, and is deleted once setup completes. From then on `/install` redirects
to the gallery and its API routes refuse to run again.

The wizard writes `gallery.yaml`, `settings.yaml` and `content/install.json`.
When you enter an API key in the wizard, it is stored in `install.json`;
environment-only keys are not copied there. If the server already has Immich
credentials configured, the wizard can reuse them for that same server without
showing the key in the browser. Changing the server URL requires entering a key
for that server.

The next section lists what the wizard writes, and environment variables take precedence over it.

## What the Setup Wizard Writes

The wizard at `/install` writes three files into `content/`:

| File                    | Contents                                                                                         |
| ----------------------- | ------------------------------------------------------------------------------------------------ |
| `content/gallery.yaml`  | The albums you picked                                                                            |
| `content/settings.yaml` | Site title, subtitle, theme — only if it does not exist yet                                      |
| `content/install.json`  | Immich URL, a wizard-entered API key when supplied, a generated site secret, admin password hash |

> [!IMPORTANT]
> **`content/install.json` may hold credentials.** It is written with mode
> `0600`; if you entered an API key in the wizard, a backup of `content/` also
> contains that key. An API key supplied only through the environment remains
> in the environment and is not copied into the file. The admin password is
> stored as an scrypt hash, not as you typed it.

Nothing is written until your credentials have been verified against your Immich
server, so a typo cannot leave you with an "installed" site that loads no photos.

## Environment Variables Always Win

`IMMICH_API_URL`, `IMMICH_API_KEY`, `AUTH_SECRET` and `ADMIN_PASSWORD` override
anything in `install.json`, so any of them can be rotated by setting the variable
— no need to touch the file. `SITE_PASSWORD` works the same way over `sitePassword` in `settings.yaml`,
`CONTACT_NOTIFY_URL` over `contact.notifyUrl`, `MAP_TILE_API_KEY` (or legacy
`CARTO_API_KEY`) over `mapTiles.apiKey`, and `PROOFING_ALLOW_GUEST_UPLOADS`
over `proofing.allowGuestUploads`.

Set all of them up front and the wizard never appears, which is the usual choice
for an infrastructure-as-code deployment.

## Environment Variables

Set in `.env.local`, or in the Docker environment.

```env
# Required
IMMICH_API_URL=http://your-immich-server:2283
IMMICH_API_KEY=your-api-key

# Optional
SITE_TITLE=My Photography            # default: "Gallery"
SITE_SUBTITLE=A visual journal        # default: empty
CACHE_TTL=300                          # seconds, default: 300
STALE_MAX_AGE=86400                    # seconds an expired cache entry survives during an outage, default: 86400 (24h), 0 disables
CACHE_DIR=/app/cache                   # optional persistent disk cache for thumbnails & previews, default: off
CACHE_MAX_MB=500                       # disk cache size limit in MiB, default: 500
DEMO_MODE=false                        # run with bundled sample photos and no Immich server, default: false
IMMICH_TIMEOUT_MS=15000                # Immich response wait, default: 15000
IMAGE_CACHE_VERSION=1                  # bump to bust browser image caches, default: off
RATE_LIMIT_RPM=1500                    # requests/min/IP for images, default: 1500
AUTH_SECRET=long-random-string        # required in production
TRUSTED_PROXY_HOPS=1                   # reverse proxies in front, default: 0
ADMIN_PASSWORD=your-secure-password   # enables /admin panel
ADMIN_AUTH_HEADER=Remote-User          # optional: trust reverse-proxy auth header for /admin (requires TRUSTED_PROXY_HOPS >= 1)
WEBHOOK_SECRET=long-random-string     # enables POST /api/webhook cache invalidation
CDN_URL=https://cdn.example.com       # serve photos and videos through a pull CDN
CARTO_API_KEY=your-carto-api-key      # optional API key for CARTO map tiles (overrides settings.yaml)
MAP_TILE_API_KEY=your-tile-api-key    # generic API key for CARTO & custom `{key}` tiles (wins over CARTO_API_KEY)
CONTACT_NOTIFY_URL=https://ntfy.sh/x  # push for new contact form messages, overrides settings.yaml
PROOFING_WEBHOOK_URL=https://…         # notify on submitted client proofing selections
PROOFING_ALLOW_GUEST_UPLOADS=false    # opt-in guest uploads into separate contributor albums, overrides settings.yaml
```

> Login and setup endpoints have their own, much lower limits that `RATE_LIMIT_RPM` does not raise — see [Rate Limiting](security.md#rate-limiting).

> Behind a reverse proxy, set `TRUSTED_PROXY_HOPS` to the number of proxies in front of the app (nginx/Traefik/Caddy = 1; Cloudflare in front of nginx = 2). When left at `0`, proxy headers (`X-Forwarded-For` / `X-Real-IP`) are ignored to prevent IP spoofing, which places proxied visitors into a shared rate-limit bucket. See [Trusted Proxies](security.md#trusted-proxies).

## Docker Compose

Every release is published to the GitHub Container Registry as
`ghcr.io/phareworks/immich-folio`, for `linux/amd64` and `linux/arm64`. No checkout
is needed — a folder with this `docker-compose.yml` is enough:

```yaml
services:
  lightbox:
    image: ghcr.io/phareworks/immich-folio:latest
    container_name: immich-folio
    restart: unless-stopped
    ports:
      - '127.0.0.1:7211:7211'
    env_file:
      - path: .env.local
        required: false
    volumes:
      - ./content:/app/content
```

```bash
docker compose up -d
```

The gallery will be available at `http://localhost:7211`. With an empty
`content/` folder and no `.env.local` it opens the setup screen; the wizard
token is in `docker compose logs lightbox` ([First-Run Setup](#first-run-setup)).

| Tag                      | Follows                           |
| ------------------------ | --------------------------------- |
| `latest`                 | the newest release                |
| `<x.y>`, e.g. `0.21`     | patch releases of that version    |
| `<x.y.z>`, e.g. `0.21.0` | exactly that release, never moves |
| `sha-<commit>`           | the build of one commit           |

Pin a minor version (`:0.21`) if you would rather choose when a feature release
arrives; until 1.0 a minor version can change behaviour. To update:

```bash
docker compose pull && docker compose up -d
```

### Building from source

The `docker-compose.yml` in the repository builds the image from the checkout
instead (`build: .`) — the route for running your own changes:

```bash
git clone https://github.com/phareworks/immich-folio.git
cd immich-folio
docker compose up -d --build
```

## Standalone Docker

```bash
docker run -d \
  --name immich-folio \
  --restart unless-stopped \
  -p 127.0.0.1:7211:7211 \
  -v ./content:/app/content \
  ghcr.io/phareworks/immich-folio:latest
```

Add `--env-file .env.local` to configure it through environment variables
instead of the wizard. From a checkout, `docker build -t immich-folio .` builds
the image locally; use `immich-folio` as the image name then.

> [!IMPORTANT]
> The `content/` volume mount lets you update `gallery.yaml` and `about.md`
> without rebuilding the image. It must be **read-write**: the setup wizard, the
> admin panel, the journal, the favicon upload and the backup rotation all write
> into it. A `:ro` mount leaves the wizard unable to complete and the admin panel
> unable to save.

## Health Check

The container includes a built-in health check at `/api/health`:

```bash
curl http://localhost:7211/api/health
```

## Config Doctor

```bash
npm run doctor
```

Checks an installation from the terminal and prints what it finds: whether
`AUTH_SECRET` is set and long enough, whether `gallery.yaml` and
`settings.yaml` parse, whether Immich answers the three calls Folio depends on,
whether every published album ID still exists in Immich (and is shared there),
whether any password is still stored in plaintext or as an unusable bcrypt
hash, whether an enabled Impressum has a name, address, email and a second
contact channel, whether the contact form notifies anyone, and whether
`content/` can be written to.

This is the same set of checks as the **Diagnostics** page in `/admin`, but it
needs neither a running app nor an admin password — which is the point. It is
the tool for the case where the site will not come up at all. (The page adds
an alt-text report on top, which needs the albums loaded and has no CLI
counterpart.)

It runs in the shipped image too:

```bash
docker compose exec -u nextjs lightbox npm run doctor
```

No secret is ever printed — only whether something is set, and where to look.
The exit code is the worst thing it found, so it can gate a deployment script:

| Code | Meaning                         |
| ---- | ------------------------------- |
| `0`  | every check passed              |
| `1`  | warnings, no errors             |
| `2`  | at least one error              |
| `3`  | the doctor itself could not run |

Two findings are reported rather than judged. `content/` writability is tested
as the user who typed the command, and on a Docker deployment that is not the
user the app writes as — so when the paths belong to someone else, the CLI says
whose they are and leaves it at that. Run it through the container to have it
checked as the app itself:

```bash
docker compose exec -u nextjs lightbox npm run doctor
```

The other is `TRUSTED_PROXY_HOPS`, judged against the
`X-Forwarded-For` chain of a live request, and a CLI has none. It reports the
configured value and says so rather than guessing — use the Diagnostics page,
reached over your public URL, to have that one measured.

Both are printed under **NOTES** rather than among the passed checks, since
nothing was established, and counted separately in the summary line for the
same reason. Notes never affect the exit code. An unwritable path _does_ stay a
plain error when the CLI runs as the owner, which is the case that is really
about the app.

Run from a checkout, it reads `.env.local` and `.env` the way `npm run dev`
does; real environment variables and `content/install.json` are resolved in the
same order the app resolves them.

It needs **Node 22.18 or newer**, which is what runs the TypeScript directly
and is why the CLI adds no dependency of its own. The shipped image is already
on it; an older local Node is told so instead of crashing.

## Behaviour when Immich is Unreachable

Immich Folio buffers your gallery rather than merely proxying it:

- Album and asset pages keep serving the last known good data for up to `STALE_MAX_AGE`, so a restarting or briefly unreachable Immich does not take the public site down with it.
- Once nothing cached is left, they return `503`, never `404` — a `404` would tell search engines to drop a URL for content that still exists.
- Outages are never cached, so the gallery recovers as soon as Immich does.

The cache lives in the process, so it is empty right after a container restart.

## Reverse Proxy

Put Immich Folio behind nginx / Caddy / Traefik with TLS. Example Caddy config:

```
photos.example.com {
    reverse_proxy localhost:7211
}
```

> [!IMPORTANT]
> Set `TRUSTED_PROXY_HOPS` to the number of proxies in front of the app, and
> make sure they forward `X-Forwarded-For` correctly — otherwise the client IP
> comes from a header the client itself can set, which defeats the brute-force
> limits on the password endpoints. See
> [Trusted Proxies](security.md#trusted-proxies) for the setting and a
> matching nginx config.

Login cookies (admin session and gallery passwords) are marked `Secure` when the
request arrived over HTTPS, which the app learns from `X-Forwarded-Proto`. Caddy
and Traefik send it on their own; nginx needs the
`proxy_set_header X-Forwarded-Proto $scheme;` line from the config linked above.
Opening the app over plain HTTP, e.g. `http://server:7211` on a home network,
works too: the cookies are then set without `Secure`, since a browser would
discard them otherwise.

Serve Immich Folio from the root of a domain or subdomain (such as
`photos.example.com`), not from a subpath like `example.com/gallery`. Like
Immich itself, Folio assumes `/` throughout — Next.js bakes `basePath` into
client bundles at build time (so prebuilt Docker images cannot use it), and
routing, `fetch()` calls, cookies, CDN URLs, and `robots.txt` do not support
subpath prefixes.

## Reverse-Proxy Admin Authentication

If you already protect `/admin` behind a reverse proxy, SSO portal, or identity
proxy, you can skip `ADMIN_PASSWORD` and tell Immich Folio to trust the identity
header set by your proxy:

```env
TRUSTED_PROXY_HOPS=1
ADMIN_AUTH_HEADER=Remote-User
```

When `ADMIN_AUTH_HEADER` is a valid identity header name (letters, digits, and
hyphens) **and** `TRUSTED_PROXY_HOPS >= 1`, any request carrying a non-empty
value in that header is treated as an authenticated admin. You can also combine
it with `ADMIN_PASSWORD` if you want password login as a fallback when the
header is absent.

> [!IMPORTANT]
> **Security requirements (fail closed):**
>
> - **Set `TRUSTED_PROXY_HOPS >= 1`.** When `TRUSTED_PROXY_HOPS=0` (default),
>   `ADMIN_AUTH_HEADER` is ignored and a security warning is logged so direct
>   clients cannot spoof the header.
> - **Strip client-supplied headers.** Your reverse proxy MUST overwrite or
>   remove any incoming copy of the configured header before forwarding the
>   request, and Immich Folio must only be reachable through that proxy.
>   Set `X-Forwarded-Host` and `X-Forwarded-Proto` to the public host and scheme
>   so Folio can verify the origin of admin writes.
> - **Restrict who receives the header.** Configure an admin allowlist at the
>   proxy. Without one, everyone who receives the header gets admin access.
>   For example, this can include every member of a Tailscale tailnet.
> - **Do not expose `/api/admin/*` unauthenticated.** Protect `/admin` **and**
>   `/api/admin/*` with your proxy's authentication rule; otherwise callers
>   without the header are rejected with `401`, and if your proxy injects the
>   header on public routes too, every visitor would gain admin access.

Common header names (all work identically — nothing provider-specific is
hardcoded):

| Proxy / Auth layer        | Example `ADMIN_AUTH_HEADER`                |
| ------------------------- | ------------------------------------------ |
| Authelia / Authentik      | `Remote-User`                              |
| Nginx `auth_basic` / LDAP | `X-Auth-User` (set via `proxy_set_header`) |
| Traefik `forwardAuth`     | `Remote-User` or `X-Forwarded-User`        |
| Tailscale Serve           | `Tailscale-User-Login`                     |
| Cloudflare Access         | `Cf-Access-Authenticated-User-Email`       |

Example Nginx snippet (`auth_request` / `auth_basic`):

```nginx
location ~ ^/(admin|api/admin)(/|$) {
    auth_basic "Admin";
    auth_basic_user_file /etc/nginx/.htpasswd;

    proxy_pass http://127.0.0.1:7211;
    proxy_set_header Host              $http_host;
    proxy_set_header X-Forwarded-Host  $http_host;
    proxy_set_header X-Real-IP         $remote_addr;
    proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Auth-User       $remote_user;
}

location / {
    proxy_pass http://127.0.0.1:7211;
    proxy_set_header Host              $host;
    proxy_set_header X-Real-IP         $remote_addr;
    proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Auth-User       "";
}
```

The `location /` block strips the identity header on public pages. With
proxy-only authentication, this also disables draft previews, `?fresh=1`, and
diagnostic banners on those pages. To use those features, forward the header
on public pages only for authenticated users on your admin allowlist.

## CDN Mode

With `CDN_URL` set, every photo and video URL on the site points at a pull CDN
instead of this server:

```env
CDN_URL=https://cdn.example.com
```

```
https://cdn.example.com/api/image/v2:…?size=preview&w=1440
```

The CDN uses Immich Folio as its origin. The first request for a photo is a
cache miss and goes to `/api/image` as usual; every request after that is
answered by the CDN and never reaches your server or the Immich box behind it.
On a home connection with a slow uplink, that is the difference between a
gallery that crawls and one that does not.

<p align="center">
  <img src="assets/architecture-privacy-pipeline.png" width="100%" alt="Privacy and delivery pipeline: private Immich server on LAN, Immich Folio proxy encrypting asset tokens and scrubbing GPS/XMP metadata, optional pull CDN caching media, and clean public portfolio in the visitor's browser" />
</p>

**Setting up the CDN.** Create a pull zone (Bunny), a distribution
(CloudFront) or a CNAME'd subdomain (Cloudflare) whose origin is your public
Folio URL, then:

- **Cache `/api/image/*` and `/api/video/*`**, and nothing else. Pages are
  rendered per request, and other routes check cookies.
- **Include the full query string in the cache key.** `size`, `w`, the edit
  marker `e` and the `IMAGE_CACHE_VERSION` buster `v` all select a different
  file.
- **Respect the origin's `Cache-Control`.** Photos come back
  `public, max-age=31536000, immutable`; errors (429, 503, 404) come back
  `no-store` and must not be cached.
- **Forward `Range` requests** for videos, so seeking works.

**Rate limiting.** A cache miss arrives from a CDN edge, not from the visitor.
Set `TRUSTED_PROXY_HOPS` to count the CDN as a proxy (Cloudflare → Caddy = 2)
so the limiter reads the visitor's IP from `X-Forwarded-For`; otherwise a
handful of edges share one bucket. The [Config Doctor](#config-doctor) warns
when CDN mode is on with `TRUSTED_PROXY_HOPS=0`.

**What stays on this server:** pages, `/_next` assets, EXIF, the map,
downloads, the admin panel and the Open Graph images. These are either small or
carry a cookie check a CDN would bypass.

**Site passwords switch it off.** On a password-protected site, the image
route checks the visitor's unlock cookie, and a CDN would answer from its cache
without asking. So while a site password is set, photos stay on this server
whatever `CDN_URL` says, and the diagnostics page says so. Gallery (per-page)
passwords are unaffected: they already protect the page that holds the photo
links, not the image URLs themselves.

**Changing a photo.** A CDN keeps immutable responses for as long as a browser
does. Bump `IMAGE_CACHE_VERSION` after regenerating thumbnails in Immich, which
changes every URL at once, or purge the CDN. Edits made in Immich's editor need
neither: see [Edits made in Immich](#edits-made-in-immich).

The Content-Security-Policy allows the CDN's origin for `img-src` and
`media-src` automatically.

## Persistent Image Cache

By default Immich Folio streams every thumbnail and preview from Immich on each
cache miss (browsers still cache them as `immutable` for a year, unless a site
password is set). On a Raspberry Pi, Synology NAS, or older NUC with spinning
disks, setting `CACHE_DIR` enables a persistent on-disk LRU cache across
restarts:

```env
CACHE_DIR=/app/cache
CACHE_MAX_MB=500
```

Mount a writable volume in `docker-compose.yml`:

```yaml
volumes:
  - ./content:/app/content
  - ./cache:/app/cache
```

- **Only `thumbnail` and `preview` tiers are stored.** Full-resolution
  `original` and `fullsize` zoom streams are never persisted on disk.
- **Auth checks always run first.** Unpublished assets and locked sites still
  enforce `isPublishedAsset()` and the site password cookie before serving a
  cache hit.
- **LRU eviction & crash safety.** Entries are written atomically via temp
  files and renamed into place. Once disk usage exceeds `CACHE_MAX_MB`, the
  least-recently-used entries are evicted automatically; stray `.tmp-*` files
  are cleaned up on startup.
- **Invalidation.** Edits made in Immich (`e` marker) and `IMAGE_CACHE_VERSION`
  bumps map to distinct SHA-256 cache keys. Pressing **Reload** under
  **Admin → Diagnostics** clears both the in-memory cache and the disk cache
  without removing the mounted directory itself.
- **Background pre-warming.** When `CACHE_DIR` is enabled, published albums are
  automatically pre-warmed in the background after startup, reloads, and admin
  saves. Pre-warming stops at 90% of `CACHE_MAX_MB` to leave headroom for live
  traffic; progress and any failure counts appear under **Admin → Diagnostics**.
- **Response header.** When `CACHE_DIR` is active, `/api/image/*` sets
  `X-Folio-Cache: HIT` or `X-Folio-Cache: MISS` for easy verification.

## Demo Mode

Run Immich Folio with bundled sample photographs and zero Immich instance or
`content/` files:

```bash
docker run --rm -p 7211:7211 -e DEMO_MODE=true ghcr.io/phareworks/immich-folio:latest
```

- Serves 3 sample albums across 2 subpages with real EXIF metadata, GPS
  coordinates, ThumbHash blur placeholders, downloads, 1:1 zoom, client proofing,
  and `/map`.
- Generates an ephemeral `AUTH_SECRET` automatically when unset in demo mode,
  and reports `{ status: "ok", immich: "demo", demo: true }` on `/api/health`.
- Also powers deterministic public-gallery Playwright tests in CI via
  `npm run test:e2e:demo`.

## Edits made in Immich

Photos edited in Immich's own editor (crop, rotate) appear as edited
everywhere: in the grid, the lightbox, the zoom, share images, the map and
downloads. Immich keeps an edit apart from the file and applies it only when
asked to, so Folio always asks for the edited rendition (for a photo that is
not edited, Immich returns the same file either way; the parameter exists
since Immich 2.5, below the 3.0 that Folio requires), and lays the grid out
with the edited proportions.

The image URL of an edited photo carries an extra `e` parameter, derived from
when the photo last changed in Immich, to the second. Image responses are cached as
`immutable` for a year and the asset ID stays the same through an edit, so
without it browsers and CDNs would keep showing the photo as it was before.
Only edited photos get a new URL; all other URLs stay as they are. A later
edit changes the parameter again, once Folio's album cache has picked it up
(`CACHE_TTL`).

Downloads of an edited photo are Immich's rendition of the edit: a
full-resolution JPEG without EXIF, named `.jpg`. Should Immich hand out the
edit in a format the location scrubber does not handle (WebP, PNG), the photo
is not downloaded rather than sent unchecked; a ZIP goes on without it and the
server log names it.

## Colour Profiles

Visitors only ever get Immich's own renditions: the `thumbnail` for grid tiles
and the `preview` for everything larger. Folio streams those bytes unchanged.
It never decodes or re-encodes a photo, so whatever colour profile Immich
embeds is what the browser sees, and colour fidelity is decided by how Immich
builds its renditions.

Immich's relevant setting is `image.colorspace` (Administration → Settings →
Image Settings), `p3` by default. Measured on Immich 3.2.0 with `p3`, thumbnail
as WebP and preview as JPEG:

| Original                                         | Thumbnail                    | Preview                      | Colours                  |
| ------------------------------------------------ | ---------------------------- | ---------------------------- | ------------------------ |
| JPEG, sRGB ICC profile                           | sRGB                         | sRGB                         | correct                  |
| HEIC from an iPhone, Display P3 ICC profile      | Display P3                   | Display P3                   | correct, wide gamut kept |
| AVIF, no ICC profile, CICP (`nclx`) BT.2020 tags | sRGB (P3 for an iPhone shot) | sRGB (P3 for an iPhone shot) | 13–37% less saturated    |

The last row is a loss in Immich, not in Folio. Immich ignores the CICP colour
description of these AVIF files and labels the BT.2020 pixel values as sRGB (or
Display P3) without converting them, so the browser shows them flatter than the
original (mean chroma, compared with the decoded original). The files measured
were AVIF exports, two of them confirmably from Lightroom. Exporting with an
embedded ICC profile, or as JPEG or HEIC, should avoid it, since ICC-tagged
originals came through correctly, but that has not been tested. Adobe RGB
originals were not part of the measurement.

After changing `image.colorspace` or replacing originals, regenerate thumbnails
in Immich and bump `IMAGE_CACHE_VERSION`, since browsers and CDNs keep the old
renditions as `immutable`.
