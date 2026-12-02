// Minimal static file server for the tests. It serves the app folder under a sub-path
// (like a GitHub Pages project site) and answers a missing file under that path with the
// app's 404.html and status 404, as GitHub Pages does.
'use strict';

const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json',
};

function serve(root, prefix) {
  const server = http.createServer((request, response) => {
    const url = new URL(request.url, 'http://localhost');
    let file = null;
    if (url.pathname.startsWith(prefix)) {
      const relative = decodeURIComponent(url.pathname.slice(prefix.length)) || 'index.html';
      const candidate = path.join(root, relative.endsWith('/') ? relative + 'index.html' : relative);
      if (candidate.startsWith(root) && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        file = candidate;
      } else {
        response.writeHead(404, { 'Content-Type': 'text/html' });
        response.end(request.method === 'HEAD' ? undefined : fs.readFileSync(path.join(root, '404.html')));
        return;
      }
    }
    if (!file) {
      response.writeHead(404, { 'Content-Type': 'text/plain' });
      response.end('not found');
      return;
    }
    response.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    response.end(request.method === 'HEAD' ? undefined : fs.readFileSync(file));
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

module.exports = { serve };

if (require.main === module) {
  // node tests/static-server.js [port]: serve the app at http://127.0.0.1:PORT/Fractal-gh/
  const root = path.resolve(__dirname, '..');
  serve(root, '/Fractal-gh/').then((server) => {
    server.close();
    http.createServer(server.listeners('request')[0]).listen(Number(process.argv[2] || 8000), '127.0.0.1');
  });
}
