import { BANNED, noSecureContextApi } from './no-secure-context-api.ts';
import { run, syntaxTester } from './test-support.ts';

const banned = (api: string) => ({
  messageId: 'banned' as const,
  data: { api, instead: BANNED.get(api) },
});

run(syntaxTester(), 'salon/no-secure-context-api', noSecureContextApi, {
  valid: [
    // The allowed replacements (ADR-0013 §1).
    'const bytes = crypto.getRandomValues(new Uint8Array(16));',
    'const agent = navigator.userAgent;',
    // Feature checks read no API.
    "const hasWorker = 'serviceWorker' in navigator;",
    // A local binding with the same name is not the browser global.
    "import { webcrypto as crypto } from 'node:crypto';\nvoid crypto.subtle.digest('SHA-256', data);",
    'function copy(navigator: { clipboard: string }) { return navigator.clipboard; }',
    'const caches = new Map();\ncaches.clear();',
    // Same names as properties of our own objects.
    'const store = { caches: 1, subtle: 2 };\nconst n = store.caches + store.subtle;',
    'const { subtle } = settings;',
    // Type positions are not uses.
    'let pending: CacheStorage | undefined;',
  ],
  invalid: [
    { code: "void crypto.subtle.digest('SHA-256', data);", errors: [banned('crypto.subtle')] },
    { code: 'const id = crypto.randomUUID();', errors: [banned('crypto.randomUUID')] },
    { code: 'const id = window.crypto.randomUUID();', errors: [banned('crypto.randomUUID')] },
    {
      code: "const id = globalThis['crypto'].randomUUID();",
      errors: [banned('crypto.randomUUID')],
    },
    { code: 'void navigator.clipboard.writeText(code);', errors: [banned('navigator.clipboard')] },
    { code: 'void navigator.clipboard?.writeText(code);', errors: [banned('navigator.clipboard')] },
    { code: 'const item = new ClipboardItem({});', errors: [banned('ClipboardItem')] },
    {
      code: "void navigator.serviceWorker.register('/sw.js');",
      errors: [banned('navigator.serviceWorker')],
    },
    { code: "void caches.open('v1');", errors: [banned('caches')] },
    { code: "void self.caches.open('v1');", errors: [banned('caches')] },
    { code: "const has = typeof caches !== 'undefined';", errors: [banned('caches')] },
    { code: 'void navigator.storage.persist();', errors: [banned('navigator.storage.persist')] },
    { code: 'void navigator.storage.estimate();', errors: [banned('navigator.storage.estimate')] },
    {
      code: 'void window.navigator.storage.persisted();',
      errors: [banned('navigator.storage.persisted')],
    },
    { code: "void navigator.wakeLock.request('screen');", errors: [banned('navigator.wakeLock')] },
    // Destructuring reads the API too.
    { code: 'const { subtle, getRandomValues } = crypto;', errors: [banned('crypto.subtle')] },
    { code: 'const { clipboard } = window.navigator;', errors: [banned('navigator.clipboard')] },
    { code: 'const { caches } = window;', errors: [banned('caches')] },
  ],
});
