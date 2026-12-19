#!/usr/bin/env node
// Local test server for the G0a probe (laptop only, no dependencies).
// Serves this folder at /probe/ with the same CSP and headers as the production Caddy site
// (docs/06-infrastructure.md §3.9) and answers the beacon /probe/r with 204, writing each beacon
// as a Caddy-style JSON access-log line, so decode-reports.mjs can be tried on the output.
//
//   node tools/gate0-probe/dev-serve.mjs [--port 8099] [--host 127.0.0.1] [--log <file>]
//
// Default log: <repo>/out/probe/dev-probe-report.log (*.log is git-ignored).
import { createServer } from 'node:http';
import { appendFile, mkdir, readFile } from 'node:fs/promises';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');

// Exactly the probe CSP of the shared contract (architecture §7.3, Caddyfile).
export const PROBE_CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' http: data:; media-src 'self' http: blob:; connect-src 'self' http:; worker-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const COMMON = { 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff' };
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};
// Like the deploy (rsync excludes): never serve the Node tools, the README or dot files.
const SERVED = new Set(Object.keys(TYPES));

function parseArgs(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') o.help = true;
    else if (a.startsWith('--')) o[a.slice(2)] = argv[++i];
  }
  return o;
}

const args = parseArgs(process.argv.slice(2));
if (args.help) {
  console.log('Usage: node tools/gate0-probe/dev-serve.mjs [--port 8099] [--host 127.0.0.1] [--log <file>]');
  process.exit(0);
}
const port = Number(args.port ?? 8099);
const host = args.host ?? '127.0.0.1';
const logFile = resolve(args.log ?? join(repo, 'out', 'probe', 'dev-probe-report.log'));
await mkdir(dirname(logFile), { recursive: true });

async function logBeacon(req, status) {
  // Same shape as Caddy's JSON access log with `request>headers delete` (no headers kept).
  const line = {
    level: 'info',
    ts: Date.now() / 1000,
    logger: 'http.log.access.probe_report',
    msg: 'handled request',
    request: {
      remote_ip: req.socket.remoteAddress,
      proto: `HTTP/${req.httpVersion}`,
      method: req.method,
      host: req.headers.host,
      uri: req.url,
    },
    status,
    size: 0,
  };
  await appendFile(logFile, JSON.stringify(line) + '\n', { mode: 0o644 });
}

function send(res, status, headers, body) {
  res.writeHead(status, { ...COMMON, ...headers });
  res.end(body);
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const path = url.pathname;
  try {
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { Allow: 'GET, HEAD' });
    if (path === '/' || path === '/probe') return send(res, 308, { Location: '/probe/' });
    if (!path.startsWith('/probe/')) return send(res, 404, { 'Content-Type': 'text/plain' }, 'Not found');
    const h = { 'Content-Security-Policy': PROBE_CSP };
    if (path === '/probe/r') {
      await logBeacon(req, 204);
      return send(res, 204, { ...h, 'Cache-Control': 'no-store' });
    }
    const rel = decodeURIComponent(path.slice('/probe/'.length)) || 'index.html';
    const file = resolve(here, rel);
    const ext = extname(file);
    const hidden = file.slice(here.length).split(sep).some((p) => p.startsWith('.'));
    if (!file.startsWith(here + sep) || hidden || !SERVED.has(ext)) {
      return send(res, 404, { ...h, 'Content-Type': 'text/plain' }, 'Not found');
    }
    const body = await readFile(file);
    return send(res, 200, { ...h, 'Content-Type': TYPES[ext], 'Cache-Control': 'no-cache' }, req.method === 'HEAD' ? undefined : body);
  } catch (e) {
    const code = e && e.code === 'ENOENT' ? 404 : e instanceof URIError ? 400 : 500;
    return send(res, code, { 'Content-Type': 'text/plain' }, code === 404 ? 'Not found' : 'Error');
  } finally {
    // Never print the query string: it can hold a report (no credentials, but no need to echo it).
    console.log(`${new Date().toISOString()} ${req.method} ${path} -> ${res.statusCode}`);
  }
});

server.listen(port, host, () => {
  console.log(`Salon probe (dev): http://${host === '0.0.0.0' ? '<this-laptop>' : host}:${port}/probe/`);
  console.log(`Beacon log: ${logFile}`);
  console.log(`Decode:     node ${join('tools', 'gate0-probe', 'decode-reports.mjs')} --out <dir> ${logFile}`);
});
