// A tiny local test page that records every keydown and keyup (GZ-04: GT-1, GT-4).
// Served from 127.0.0.1 on a random port, with a CSP like the app's (no inline script; 03 §7.3),
// so the old browser never loads anything but this page. The script is ES5: it runs in Chromium 79.
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

export const PAGE_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Salon key check</title>
<script src="/keys.js"></script>
</head>
<body>
<p>Salon key check page (GZ-04). It records key events; nothing else.</p>
</body>
</html>
`;

/** Records into `window.__salonKeyLog`; counts CSP violations; sets `__salonKeyPageReady`. */
export const PAGE_SCRIPT = `(function () {
  'use strict';
  var log = [];
  window.__salonKeyLog = log;
  window.__salonCspViolations = 0;
  function record(event) {
    log.push({
      type: event.type,
      key: String(event.key),
      code: String(event.code),
      keyCode: event.keyCode,
      which: event.which,
      isTrusted: event.isTrusted
    });
  }
  window.addEventListener('keydown', record, true);
  window.addEventListener('keyup', record, true);
  document.addEventListener('securitypolicyviolation', function () {
    window.__salonCspViolations += 1;
  });
  window.__salonKeyPageReady = true;
})();
`;

export const PAGE_CSP =
  "default-src 'none'; script-src 'self'; base-uri 'none'; form-action 'none'";

/** Expressions the checks evaluate in the page (`Runtime.evaluate`, `page.evaluate`). */
export const PAGE_EXPRESSIONS = {
  ready: 'window.__salonKeyPageReady === true',
  /** Returns the log so far and empties it, so each press is checked on its own. */
  takeLog: 'window.__salonKeyLog.splice(0, window.__salonKeyLog.length)',
  cspViolations: 'window.__salonCspViolations',
  userAgent: 'navigator.userAgent',
} as const;

export interface KeyPage {
  /** `http://127.0.0.1:<port>/` */
  readonly url: string;
  close(): Promise<void>;
}

/** Starts the page server on 127.0.0.1 and a free port. */
export async function startKeyPage(): Promise<KeyPage> {
  const server = createServer((request, response) => {
    const headers = {
      'Content-Security-Policy': PAGE_CSP,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    };
    if (request.method === 'GET' && request.url === '/') {
      response.writeHead(200, { ...headers, 'Content-Type': 'text/html; charset=utf-8' });
      response.end(PAGE_HTML);
    } else if (request.method === 'GET' && request.url === '/keys.js') {
      response.writeHead(200, { ...headers, 'Content-Type': 'text/javascript; charset=utf-8' });
      response.end(PAGE_SCRIPT);
    } else {
      response.writeHead(404, { ...headers, 'Content-Type': 'text/plain; charset=utf-8' });
      response.end('not found\n');
    }
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}/`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.closeAllConnections();
        server.close((error) => (error === undefined ? resolve() : reject(error)));
      }),
  };
}
