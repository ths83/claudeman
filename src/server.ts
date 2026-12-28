import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import MarkdownIt from 'markdown-it';
import { readFrontmatter } from './frontmatter.ts';
import { hasSecret, publicItem, publicProblem, type Redactor } from './redact.ts';
import type { ScanResult } from './types.ts';
import type { Change } from './watch.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const FONT = path.join(ROOT, 'node_modules/@fontsource-variable/recursive/files/recursive-latin-mono-normal.woff2');
const FILES: Record<string, [file: string, type: string]> = {
  '/': [path.join(ROOT, 'public/index.html'), 'text/html; charset=utf-8'],
  '/app.js': [path.join(ROOT, 'public/app.js'), 'text/javascript; charset=utf-8'],
  '/text.js': [path.join(ROOT, 'public/text.js'), 'text/javascript; charset=utf-8'],
  '/theme.js': [path.join(ROOT, 'public/theme.js'), 'text/javascript; charset=utf-8'],
  '/style.css': [path.join(ROOT, 'public/style.css'), 'text/css; charset=utf-8'],
  '/favicon.svg': [path.join(ROOT, 'public/favicon.svg'), 'image/svg+xml'],
  '/recursive.woff2': [FONT, 'font/woff2'],
};

const HEADERS = {
  'Content-Security-Policy':
    "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Cross-Origin-Opener-Policy': 'same-origin',
};

const markdown = new MarkdownIt({ html: false, linkify: false }).disable('image');
markdown.renderer.rules.link_open = (tokens, i, options, _env, self) => {
  const token = tokens[i]!;
  const href = String(token.attrGet('href') ?? '');
  // A relative link points to a file beside the skill, and the server does not serve that file.
  if (!/^https?:/i.test(href)) token.attrs = null;
  else {
    token.attrSet('rel', 'noreferrer noopener');
    token.attrSet('target', '_blank');
  }
  return self.renderToken(tokens, i, options);
};

// The alignment of a table cell is an inline style, and the Content-Security-Policy blocks it.
for (const rule of ['th_open', 'td_open']) {
  markdown.renderer.rules[rule] = (tokens, i, options, _env, self) => {
    tokens[i]!.attrs = null;
    return self.renderToken(tokens, i, options);
  };
}

export type AppServer = { server: http.Server; broadcast: (change: Change) => void };

export function createServer(current: () => ScanResult, redactor: Redactor): AppServer {
  const clients = new Set<http.ServerResponse>();

  const json = (res: http.ServerResponse, status: number, value: unknown) => {
    res.writeHead(status, { ...HEADERS, 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(value));
  };

  const fullText = (file: string): { html: string; hidden: boolean } => {
    const raw = fs.readFileSync(file, 'utf8');
    if (hasSecret(raw)) return { html: '', hidden: true };
    return { html: markdown.render(redactor.text(readFrontmatter(raw).body)), hidden: false };
  };

  const server = http.createServer((req, res) => {
    const port = req.socket.localPort;
    const host = req.headers.host;
    // DNS rebinding gives another website this address, but the Host header keeps the name of that website.
    if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) return json(res, 403, { error: 'host' });
    if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'method' });
    const pathname = (req.url ?? '/').split(/[?#]/)[0] ?? '/';
    const site = req.headers['sec-fetch-site'];
    const opensPage = pathname === '/' && req.headers['sec-fetch-mode'] === 'navigate';
    if (site && site !== 'same-origin' && site !== 'none' && !opensPage) return json(res, 403, { error: 'site' });

    try {
      const file = Object.hasOwn(FILES, pathname) ? FILES[pathname] : undefined;
      if (file) {
        const data = fs.readFileSync(file[0]);
        res.writeHead(200, { ...HEADERS, 'Content-Type': file[1] });
        return res.end(data);
      }
      if (pathname === '/api/health') return json(res, 200, { ok: true, pid: process.pid });
      if (pathname === '/api/items') {
        const { items, problems } = current();
        return json(res, 200, {
          items: items.map((i) => publicItem(i, redactor)),
          problems: problems.map((p) => publicProblem(p, redactor)),
        });
      }
      if (pathname === '/api/events') {
        res.writeHead(200, { ...HEADERS, 'Content-Type': 'text/event-stream', Connection: 'keep-alive' });
        res.write('retry: 1000\n\nevent: ready\ndata: {}\n\n');
        clients.add(res);
        req.on('close', () => clients.delete(res));
        return;
      }
      const id = /^\/api\/items\/([0-9a-f]{16})$/.exec(pathname)?.[1];
      const item = id && current().items.find((i) => i.id === id);
      if (!item) return json(res, 404, { error: 'not-found' });
      const body = item.hasBody ? fullText(item.path) : { html: '', hidden: false };
      return json(res, 200, { ...publicItem(item, redactor), ...body });
    } catch (error) {
      // The message of a file error contains a path, so only its code goes to the log.
      console.error('request failed:', (error as NodeJS.ErrnoException).code ?? 'unknown');
      if (!res.headersSent) json(res, 500, { error: 'server' });
      else res.end();
    }
  });

  const heartbeat = setInterval(() => {
    for (const c of clients) c.write(': ok\n\n');
  }, 25_000);
  heartbeat.unref();
  server.on('close', () => clearInterval(heartbeat));

  return {
    server,
    broadcast: (change) => {
      const text = `event: changed\ndata: ${JSON.stringify(change)}\n\n`;
      for (const c of clients) c.write(text);
    },
  };
}
