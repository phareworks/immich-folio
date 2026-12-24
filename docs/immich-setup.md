# Immich setup

What Immich Folio needs from your Immich server: a version, an API key with the right permissions, and for one feature a server setting.

**Contents:**

- [Requirements](#requirements)
- [API key permissions](#api-key-permissions)
- [Full-size images for HEIC and RAW zoom](#full-size-images-for-heic-and-raw-zoom)
- [Which albums are published](#which-albums-are-published)

## Requirements

- **Immich 3.0 or newer (including 4.0.x).** Immich 3.0 changed how album assets are retrieved; earlier versions are not supported as of v0.9.0. On an older server, albums render with the correct title but no photos, and the map stays empty. The app logs a warning naming this as the likely cause.
- Node.js 20+ (or just use the Docker image).

## API key permissions

Create a dedicated API key in Immich under **Account Settings → API Keys**. Immich Folio only needs **read access** — it never modifies your library.

<p align="center">
  <img src="assets/architecture-immich-permissions.png" width="100%" alt="Immich API key scopes: required read scopes (album.read, asset.read, asset.view), optional asset.download for zoom and ZIPs, and zero write permissions needed" />
</p>

| Permission       | Required                    | Used for                                                                                                                                     |
| ---------------- | --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `album.read`     | ✅ Yes                      | List and fetch album metadata & photo lists                                                                                                  |
| `asset.read`     | ✅ Yes                      | Fetch asset metadata, EXIF data and search results                                                                                           |
| `asset.view`     | ✅ Yes                      | Stream image/video files (thumbnail, preview, video playback)                                                                                |
| `asset.download` | Only for zoom and downloads | Stream originals: [photo zoom](gallery-features.md#photo-zoom) on JPEG/AVIF and [originals download](gallery-features.md#originals-download) |

> **Zoom and downloads need `asset.download`.** Without it Immich answers `403` for the original file, so the zoom button reports that full resolution is unavailable and downloads fail. Leave it off if you use neither feature.

> **No write permissions needed.** `album.create`, `asset.upload`, `asset.delete`, etc. can all be left **off**.

> **Tip (Admin Panel):** The Admin Panel also uses `POST /search/metadata` to browse your full library for the hero image picker. This is covered by `asset.read` — no additional permission required.

## Full-size images for HEIC and RAW zoom

[Photo zoom](gallery-features.md#photo-zoom) on formats a browser cannot display (HEIC, RAW and similar) uses Immich's full-size rendition. Turn on _Administration › Settings › Image Settings › Full-size image_ (JPEG format) and run the _Generate Thumbnails_ job for existing photos. JPEG and AVIF photos zoom without this setting.

### Image formats & Immich 4.0 HDR previews

For public portfolios, **keep thumbnail, preview, and full-size formats set to JPEG** in Immich:

- **JPEG** works in every browser, keeps HEIC/RAW/edited 1:1 zoom and single-photo OG social cards working, and in **Immich 4.0+** automatically produces **Ultra HDR JPEG** previews for compatible HDR and RAW sources. Folio preserves ISO 21496-1 HDR gain map metadata during GPS scrubbing on zoom and download.
- **Avoid JPEG XL (`image/jxl`)** for preview and full-size formats on public portfolios: browsers without JPEG XL support cannot render proxied images, HEIC/RAW/edited zoom returns `404` (only JPEG and AVIF are scrubbed/served), and single-photo OG social cards fall back to the typographic card.

## Which albums are published

Only the albums listed in `content/gallery.yaml` are reachable. Whether an album is shared in Immich makes no difference: the allowlist in `gallery.yaml` is the whole protection, and the admin panel can publish any album of the account.

> **Proofing contributor links (Immich 4.0+):** New shared links default to _Allow upload: off_ in Immich 4.0. When creating a contributor upload link for collaborative proofing, explicitly enable _Allow upload_ in Immich.
