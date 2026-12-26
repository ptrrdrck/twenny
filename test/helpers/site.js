// The site as GitHub Pages serves it, for the browser tests: the repo's own files,
// except where a pretend deploy has changed one.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {extname} from 'node:path';

const ROOT = new URL('../../', import.meta.url);
const TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json'
};
export const source = file => readFile(new URL(file, ROOT), 'utf8');

export async function serveSite() {
  let changed = {}, date = new Date(0).toUTCString();
  const site = {
    offline: false,
    // {file: text}: what this deploy changes (null: not there); the rest is as in the repo.
    deploy(files = {}) { changed = files; date = new Date().toUTCString(); },
    close() { server.closeAllConnections(); server.close(); }
  };
  const server = createServer(async (req, res) => {
    if (site.offline) return req.socket.destroy();
    const file = decodeURIComponent(new URL(req.url, 'http://site').pathname).replace(/^\/twenny\//, '') || 'index.html';
    try {
      const body = file in changed ? changed[file] : await readFile(new URL(file, ROOT));
      if (body === null) throw new Error('Not in this deploy');
      res.writeHead(200, {'content-type': TYPES[extname(file)] || 'text/plain', 'last-modified': date, age: '1', 'cache-control': 'max-age=600'}).end(body);
    } catch (e) {
      res.writeHead(404).end();
    }
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  site.url = `http://127.0.0.1:${server.address().port}/twenny/`;
  return site;
}
