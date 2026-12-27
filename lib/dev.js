'use strict';
// Local-only process. Production imports neither this server nor its filesystem adapter.
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { check, conflict, digest, token } = require('./common');
const { createService } = require('./service');

function localStore(directory) {
  if (process.env.VERCEL || process.env.NODE_ENV === 'production')
    throw new Error('Local storage is disabled in production.');
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  function file(id) {
    if (!/^[a-f0-9]{64}$/.test(id)) throw new Error('Unexpected local identifier.');
    return path.join(directory, id + '.json');
  }
  function read(id) {
    try {
      const json = fs.readFileSync(file(id), 'utf8');
      return { id, etag: digest(json), account: JSON.parse(json) };
    } catch (e) {
      if (e.code === 'ENOENT') return null;
      throw e;
    }
  }
  // Synchronous checks and writes emulate a conditional commit in this single dev process.
  function write(row) {
    if ((read(row.id)?.etag || null) !== row.etag) throw conflict();
    const json = JSON.stringify(row.account);
    check(
      Buffer.byteLength(json) <= 3000000,
      413,
      'Workspace storage is full. Remove an old case or shorten the documents.',
    );
    const temp = file(row.id) + '.' + token(8);
    fs.writeFileSync(temp, json, { mode: 0o600, flag: 'wx' });
    fs.renameSync(temp, file(row.id));
    row.etag = digest(json);
  }
  function remove(row) {
    if (read(row.id)?.etag !== row.etag) throw conflict();
    fs.unlinkSync(file(row.id));
  }
  return { read, write, remove };
}

function devServer(directory) {
  const service = createService(localStore(directory), true);
  const publicDir = path.resolve(__dirname, '../public');
  const types = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.pdf': 'application/pdf',
    '.woff2': 'font/woff2',
    '.txt': 'text/plain; charset=utf-8',
    '.png': 'image/png',
    '.ico': 'image/x-icon',
    '.webp': 'image/webp',
  };
  return http.createServer((req, res) => {
    let pathname;
    try {
      if (!/^(?:127\.0\.0\.1|localhost)(?::\d+)?$/i.test(req.headers.host || '')) throw new Error();
      pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    } catch {
      res.writeHead(400).end();
      return;
    }
    if (pathname === '/api/service') return service(req, res);
    if (pathname === '/') pathname = '/index.html';
    const file = path.resolve(publicDir, '.' + pathname);
    const mime = types[path.extname(file)];
    if (
      !['GET', 'HEAD'].includes(req.method) ||
      !file.startsWith(publicDir + path.sep) ||
      !/^\/[\w./-]+$/.test(pathname) ||
      !mime ||
      !fs.statSync(file, { throwIfNoEntry: false })?.isFile()
    ) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, {
      'Content-Type': mime,
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
    });
    if (req.method === 'HEAD') res.end();
    else fs.createReadStream(file).pipe(res);
  });
}
module.exports = { devServer, localStore };

if (require.main === module) {
  const port = Number(process.env.PORT || 3000);
  const dir = path.resolve(__dirname, '../node_modules/.shortfall-local');
  devServer(dir).listen(port, '127.0.0.1', () => {
    console.log('Shortfall local development at http://127.0.0.1:' + port + ' (isolated mock storage)');
  });
}
