import { NextResponse } from 'next/server';
import { withAdmin } from '@/lib/admin/withAdmin';
import { promises as fs } from 'fs';
import path from 'path';
import { atomicWrite } from '@/lib/atomicWrite';

const CONTENT_DIR = path.resolve(process.cwd(), 'content');
const DEST = 'favicon.svg';

const MAX_SIZE = 512 * 1024; // 512 kB
const MAX_MULTIPART_BYTES = MAX_SIZE + 64 * 1024;

/** Disallowed active/external constructs in uploaded SVGs (defence in depth alongside sandbox CSP). */
const UNSAFE_SVG_PATTERNS: readonly RegExp[] = [
  /<!\s*(?:doctype|entity)\b/i,
  /<\s*(?:script|foreignobject|iframe|object|embed|applet|meta|link|base|audio|video)\b/i,
  /\bon[a-z]+\s*=/i,
  /(?:javascript|vbscript)\s*:/i,
  /data\s*:\s*(?:text\/html|image\/svg\+xml|application\/)/i,
  /(?:xlink:)?href\s*=\s*["']?\s*(?:https?:|\/\/)/i,
];

function isSafeSvg(text: string): boolean {
  const trimmed = text.trim();
  if (!/<svg[\s>]/i.test(trimmed) || !/<\/svg>/i.test(trimmed)) return false;
  return !UNSAFE_SVG_PATTERNS.some((re) => re.test(trimmed));
}

/** Detect raster image format strictly from file magic bytes rather than trusting `file.type`. */
function detectRasterMime(buf: Buffer): 'image/png' | 'image/jpeg' | 'image/x-icon' | null {
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  if (buf.length >= 4 && buf[0] === 0x00 && buf[1] === 0x00 && buf[2] === 0x01 && buf[3] === 0x00) {
    return 'image/x-icon';
  }
  return null;
}

/**
 * Write via temp file + rename, the same pattern yaml-service uses: GET
 * /api/favicon reads this path on every request, so a plain writeFile would
 * let a concurrent read see a half-written icon.
 */
async function writeFavicon(content: Buffer | string): Promise<void> {
  await fs.mkdir(CONTENT_DIR, { recursive: true });
  const dest = path.join(CONTENT_DIR, DEST);
  await atomicWrite(dest, content);
}

export const PUT = withAdmin(async (request: Request) => {
  const declared = Number(request.headers.get('content-length') ?? '');
  if (Number.isFinite(declared) && declared > MAX_MULTIPART_BYTES) {
    return NextResponse.json({ error: 'Payload too large' }, { status: 413 });
  }

  let body: FormData;
  try {
    body = await request.formData();
  } catch {
    return NextResponse.json({ error: 'Invalid form data' }, { status: 400 });
  }

  // A plain text field named "file" also satisfies `body.get('file')`, and the
  // .size/.arrayBuffer() calls below would then throw a 500 on what is really
  // a malformed request.
  const file = body.get('file');
  if (!(file instanceof File)) {
    return NextResponse.json({ error: 'Missing file' }, { status: 400 });
  }

  if (file.size > MAX_SIZE) {
    return NextResponse.json({ error: 'File must be under 512 kB' }, { status: 400 });
  }

  const buf = Buffer.from(await file.arrayBuffer());

  // SVG passes through only after rejecting scripts, event handlers, foreignObject,
  // DTD/entities, and external hrefs (defence in depth alongside sandbox CSP).
  if (file.type === 'image/svg+xml') {
    const text = buf.toString('utf-8');
    if (!isSafeSvg(text)) {
      return NextResponse.json(
        {
          error:
            'Invalid or unsafe SVG file (scripts, event handlers, and external links are not allowed).',
        },
        { status: 400 },
      );
    }
    await writeFavicon(buf);
    return NextResponse.json({ success: true, message: 'Favicon updated.' });
  }

  // Raster formats (PNG, ICO, JPEG) — verify magic bytes instead of trusting `file.type`.
  const detectedMime = detectRasterMime(buf);
  if (!detectedMime) {
    return NextResponse.json(
      { error: 'Unsupported or invalid image file. Use SVG, PNG, ICO, or JPEG.' },
      { status: 400 },
    );
  }

  const b64 = buf.toString('base64');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">
  <image href="data:${detectedMime};base64,${b64}" width="32" height="32"/>
</svg>
`;

  await writeFavicon(svg);
  return NextResponse.json({ success: true, message: 'Favicon updated.' });
});

/** Clean up stale favicon files left by a previous upload of a different format. */
export const DELETE = withAdmin(async () => {
  try {
    await fs.unlink(path.join(CONTENT_DIR, DEST));
    return NextResponse.json({
      success: true,
      message: 'Custom favicon removed. Default restored.',
    });
  } catch {
    return NextResponse.json({ error: 'No custom favicon to remove' }, { status: 404 });
  }
});
