import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { mkdir, mkdtemp, open, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { check, HttpError } from './errors.mjs';

const maxBytes = 64 * 1024 * 1024;
const tooBig = '单个附件不能超过 64 MB。';
const download = 'application/octet-stream';
const missing = '找不到该附件。';

function filename(header) {
  let name;
  try {
    name = decodeURIComponent(header || '').trim();
  } catch {
    throw new HttpError(400, '附件名编码无效。');
  }
  check(name && name !== '.' && name !== '..' && [...name].length <= 255 &&
    !/[\/\\\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(name),
    '请提供有效的附件名。');
  return name;
}

// Neither an extension nor a browser-supplied Content-Type authorizes inline display.
function detectMime(bytes) {
  const prefix = bytes.toString('latin1');
  if (/^%PDF-[12]\.\d/.test(prefix)) return 'application/pdf';
  if (prefix.startsWith('\x89PNG\r\n\x1a\n')) return 'image/png';
  if (prefix.startsWith('\xff\xd8\xff')) return 'image/jpeg';
  if (/^GIF8[79]a/.test(prefix)) return 'image/gif';
  if (/^RIFF....WEBPVP8[ XL]/s.test(prefix)) return 'image/webp';
  return download;
}

export async function upload(req, directory) {
  const name = filename(req.headers['x-filename']);
  check(!(Number(req.headers['content-length']) > maxBytes), tooBig, 413);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const staging = await mkdtemp(join(directory, '.upload-'));
  const id = randomUUID();
  try {
    const file = await open(join(staging, 'blob'), 'wx', 0o600);
    let size = 0;
    const prefix = Buffer.alloc(16);
    try {
      for await (const chunk of req.iterator({ destroyOnReturn: false })) {
        if (size < prefix.length) chunk.copy(prefix, size);
        size += chunk.length;
        check(size <= maxBytes, tooBig, 413);
        await file.writeFile(chunk);
      }
      await file.sync();
    } finally {
      await file.close();
    }
    const meta = { id, name, size, mime: detectMime(prefix.subarray(0, size)) };
    await writeFile(join(staging, 'meta.json'), JSON.stringify(meta), { mode: 0o600, flush: true });
    await rename(staging, join(directory, id));
    return meta;
  } catch (error) {
    await rm(staging, { recursive: true, force: true });
    throw error;
  }
}

function rangeFor(header, size) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header);
  if (!match || (!match[1] && !match[2])) return;
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1;
  check(start <= end && start < size, '请求的附件范围无效。', 416);
  return { start, end };
}

export async function sendFile(req, res, directory, id) {
  check(/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id), missing, 404);
  const folder = join(directory, id);
  const meta = JSON.parse(await readFile(join(folder, 'meta.json'), 'utf8'));
  const file = await open(join(folder, 'blob'), constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const { size } = await file.stat();
    check(meta.id === id && meta.size === size, '附件不完整。', 500);
    const bytes = Buffer.alloc(16);
    const { bytesRead } = await file.read(bytes, 0, 16, 0);
    const mime = detectMime(bytes.subarray(0, bytesRead));
    const encoded = encodeURIComponent(meta.name).replace(/['()*]/g, ch => '%' + ch.charCodeAt(0).toString(16));
    const action = mime === download ? 'attachment' : 'inline';
    const range = rangeFor(req.headers.range, size);
    res.setHeader('Content-Type', mime);
    res.setHeader('Content-Disposition', `${action}; filename="attachment"; filename*=UTF-8''${encoded}`);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'self'; base-uri 'none'");
    if (range) {
      res.statusCode = 206;
      res.setHeader('Content-Range', `bytes ${range.start}-${range.end}/${size}`);
    }
    res.setHeader('Content-Length', range ? range.end - range.start + 1 : size);
    if (req.method === 'HEAD' || !size) return res.end();
    await pipeline(file.createReadStream({ ...range, start: range?.start ?? 0, autoClose: false }), res);
  } finally {
    await file.close();
  }
}
