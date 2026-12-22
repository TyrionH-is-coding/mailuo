import { createServer } from 'node:http';
import { readFile, realpath } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { check, HttpError } from './backend/errors.mjs';
import { openState } from './backend/state.mjs';
import { upload, sendFile } from './backend/files.mjs';
import { createAI } from './backend/ai.mjs';
import { folderAction } from './backend/folders.mjs';

const root = fileURLToPath(new URL('.', import.meta.url));
const publicDir = join(root, 'public');
const staticTypes = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp',
  '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff',
};

function json(res, value, status = 200) {
  const data = JSON.stringify(value);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(data);
}

function localPath(req) {
  const host = req.headers.host?.toLowerCase();
  const port = req.socket.localPort;
  const localHosts = [`127.0.0.1:${port}`, `localhost:${port}`];
  if (port === 80) localHosts.push('127.0.0.1', 'localhost');
  const { origin, 'sec-fetch-site': site } = req.headers;
  check(req.headersDistinct.host?.length === 1 && localHosts.includes(host) &&
    (origin === undefined || origin === `http://${host}`) &&
    (!site || site === 'same-origin' || site === 'none'),
    '仅允许从本机同源页面访问。', 403);
  let path;
  try {
    path = decodeURIComponent(req.url.split('?')[0]);
  } catch {
    throw new HttpError(400, '请求路径编码无效。');
  }
  check(path.startsWith('/') && !path.includes('//') && !/[\\\u0000-\u001f]/.test(path)
    && !path.split('/').some(part => part.startsWith('.')), '请求路径无效。');
  return path;
}

async function body(req, limit) {
  check(/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || ''), '请发送 JSON 格式的数据。', 415);
  const tooLarge = '请求内容过大，请减少记录或文字后重试。';
  check(!(Number(req.headers['content-length']) > limit), tooLarge, 413);
  let size = 0;
  const chunks = [];
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    check(size <= limit, tooLarge, 413);
    chunks.push(chunk);
  }
  try {
    const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
    if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  } catch {}
  throw new HttpError(400, '请求内容必须是有效的 JSON 对象。');
}

async function serveStatic(path, res) {
  const file = path === '/' ? 'index.html' : path.slice(1);
  const type = staticTypes[extname(file)];
  check(type, '找不到该资源。', 404);
  const filePath = await realpath(join(publicDir, file));
  check(filePath.startsWith(await realpath(publicDir) + sep), '找不到该资源。', 404);
  const data = await readFile(filePath);
  res.writeHead(200, {
    'Content-Type': type, 'Content-Length': data.length,
    'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; frame-src 'self' blob:; object-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'self'",
  });
  res.end(data);
}

export function createMapServer({
  dataDir = resolve(process.env.DATA_DIR || join(root, '.data')),
  ai = createAI(),
} = {}) {
  check(dataDir !== publicDir && !dataDir.startsWith(publicDir + sep),
    '数据目录不能位于公开的静态目录中。');
  const state = openState(dataDir);
  const files = join(dataDir, 'files');
  const closing = new AbortController();

  async function route(req, res) {
    const path = localPath(req);
    const read = req.method === 'GET' || req.method === 'HEAD';
    if (path === '/api/state') {
      if (read) return json(res, { ...state.get(), aiAvailable: ai.available });
      if (req.method === 'PUT') return json(res, state.put(await body(req, 32 * 1024 * 1024)));
    } else if (path === '/api/files') {
      if (req.method === 'POST') return json(res, await upload(req, files));
    } else if (path.startsWith('/api/files/')) {
      if (read) return sendFile(req, res, files, path.slice('/api/files/'.length));
    } else if(path==='/api/folder'){
      if(req.method==='POST'){
        check(req.headers.origin==='http://'+req.headers.host,'仅允许本机应用打开目录。',403);
        return json(res,await folderAction(dataDir,await body(req,2048)));
      }
    } else if (path === '/api/ai') {
      if (req.method === 'POST') {
        const cancel = new AbortController();
        res.once('close', () => cancel.abort());
        const input = await body(req, 512 * 1024);
        const signal = AbortSignal.any([closing.signal, cancel.signal]);
        return json(res, await ai.run(input, signal));
      }
    } else {
      check(!path.startsWith('/api/'), '找不到该接口。', 404);
      if (read) return serveStatic(path, res);
    }
    throw new HttpError(405, '该接口不支持此请求方法。');
  }

  const server = createServer({ requestTimeout: 120000, headersTimeout: 15000 }, (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    route(req, res).catch(error => {
      if (res.destroyed) return;
      if (res.headersSent) return res.destroy();
      // Discard remaining request bytes so clients receive the JSON error even
      // when a declared length lets us reject the upload before it finishes.
      if (!req.complete) req.resume();
      if (error instanceof HttpError) return json(res, { error: error.message }, error.status);
      if (['ENOENT', 'EISDIR', 'ENOTDIR', 'ELOOP'].includes(error.code)) {
        return json(res, { error: '找不到该资源。' }, 404);
      }
      console.error('请求失败', error.code || error.name);
      json(res, { error: '本地服务处理失败，请检查数据目录和磁盘空间。' }, 500);
    });
  });
  server.on('close', () => state.close());
  server.shutdown = () => {
    closing.abort();
    server.close();
    setTimeout(() => server.closeAllConnections(), 5000).unref();
  };
  return server;
}

if (import.meta.main) {
  const port = Number(process.env.PORT ?? 4317);
  check(Number.isInteger(port) && port >= 0 && port <= 65535, '端口无效。');
  process.umask(0o077);
  const server = createMapServer();
  server.listen(port, '127.0.0.1', () => {
    console.log(`科研思维地图已启动 http://127.0.0.1:${server.address().port}`);
  });
  process.once('SIGINT', server.shutdown);
  process.once('SIGTERM', server.shutdown);
}
