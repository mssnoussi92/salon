import { noRawStreamUrlLog } from './no-raw-stream-url-log.ts';
import { run, syntaxTester, TYPED_FILE, typedTester } from './test-support.ts';

// The shapes from 03 §3.4.2 and §3.4.7, cut down to what the cases use.
const PORTS = `
interface PlaybackSource { url: string; mode: 'live' | 'vod'; container: string }
interface Logger { debug(m: string, f?: object): void; info(m: string, f?: object): void;
  warn(m: string, f?: object): void; error(m: string, f?: object): void }
interface Db { put<T>(store: string, value: T): Promise<void> }
declare const log: Logger;
declare const db: Db;
declare const src: PlaybackSource;
declare const maybe: PlaybackSource | undefined;
declare const request: { url: string; endpoint: string };
declare const video: HTMLVideoElement;
`;

const typed = (code: string) => ({ code: `${PORTS}${code}`, filename: TYPED_FILE });
const leak = (sink: string) => ({ messageId: 'leak' as const, data: { sink } });

run(typedTester(), 'salon/no-raw-stream-url-log', noRawStreamUrlLog, {
  valid: [
    // Kind, id and the other fields are fine (03 §4.5: the perf log stores kind + id only).
    typed(
      "log.info('play', { kind: 'live', id: '42', mode: src.mode, container: src.container });",
    ),
    // A `url` that is not a PlaybackSource's (the redactor masks API URLs).
    typed("log.debug('request', { url: request.url, endpoint: request.endpoint });"),
    // Handing the URL to the engine is the point; that is not a log or storage.
    typed('video.src = src.url;'),
    typed('const u = src.url;\nvoid fetch(u);'),
    // An in-memory map is not storage.
    typed("const current = new Map<string, PlaybackSource>();\ncurrent.set('now', src);"),
    // A callback passed to the logger is not the logged value.
    typed("log.info('play', { at: () => src.url.length });"),
    // Types win over names: this `source` is not a PlaybackSource (the untyped run below flags it).
    typed("declare const source: { url: string };\nlog.info('epg', { url: source.url });"),
    // A number or a boolean read from the URL carries none of its text.
    typed("log.info('play', { https: src.url.startsWith('https:'), length: src.url.length });"),
    typed("const at = src.url.indexOf('/live/');\nlog.info('play', { at });"),
    // Methods on other values.
    typed("log.info('play', { mode: src.mode.toUpperCase() });"),
    typed(
      "log.debug('request', { path: request.url.slice(0, 20), host: new URL(request.url).host });",
    ),
  ],
  invalid: [
    { ...typed("log.info('play', { url: src.url });"), errors: [leak('the logger')] },
    { ...typed('log.error(`failed: ${src.url}`);'), errors: [leak('the logger')] },
    { ...typed("log.warn('failed ' + String(src.url));"), errors: [leak('the logger')] },
    // The whole source carries the URL.
    { ...typed("log.warn('play', { src });"), errors: [leak('the logger')] },
    { ...typed("log.debug('play', { ...src });"), errors: [leak('the logger')] },
    { ...typed('console.log(src);'), errors: [leak('the logger')] },
    {
      ...typed("log.info('list', { all: [src] as PlaybackSource[] });"),
      errors: [leak('the logger')],
    },
    // Trimmed, split or parsed, the URL still carries the credentials in its path.
    {
      ...typed("log.info('trimmed', { u: src.url.slice(0, 20) });"),
      errors: [leak('the logger')],
    },
    { ...typed("log.info(src.url.replace('/live/', '/'));"), errors: [leak('the logger')] },
    { ...typed("log.info('user', src.url.split('/')[4]);"), errors: [leak('the logger')] },
    { ...typed('log.info(src.url.toString());'), errors: [leak('the logger')] },
    { ...typed('log.info(src.url!.trim());'), errors: [leak('the logger')] },
    { ...typed("log.info('path', new URL(src.url).pathname);"), errors: [leak('the logger')] },
    { ...typed("log.info('u', maybe?.url.slice(0, 20));"), errors: [leak('the logger')] },
    // Through a variable.
    { ...typed('const u = src.url;\nlog.info(u);'), errors: [leak('the logger')] },
    {
      ...typed('const short = maybe?.url.slice(0, 20);\nlog.info(short);'),
      errors: [leak('the logger')],
    },
    { ...typed('const { url } = src;\nlog.info(url);'), errors: [leak('the logger')] },
    { ...typed('const { url: link = "" } = src;\nlog.info(link);'), errors: [leak('the logger')] },
    {
      ...typed("function play({ url }: PlaybackSource) { log.info('play ' + url); }"),
      errors: [leak('the logger')],
    },
    // A logger and a source held by a class, the source possibly null.
    {
      ...typed(`class Player {
  private readonly logger: Logger = log;
  private current: PlaybackSource | null = null;
  retry(): void { this.logger.warn('retry', { source: this.current }); }
}`),
      errors: [leak('the logger')],
    },
    // Storage.
    { ...typed("void db.put('history', { id: '1', url: src.url });"), errors: [leak('storage')] },
    { ...typed("localStorage.setItem('last', src.url);"), errors: [leak('storage')] },
    { ...typed("document.cookie = 'u=' + src.url;"), errors: [leak('`document.cookie`')] },
    { ...typed('window.location.hash = src.url;'), errors: [leak('`location.hash`')] },
    { ...typed("history.replaceState({ src }, '');"), errors: [leak('history state')] },
  ],
});

// Without type information (a JS file, or a broken import), names stand in for types.
run(syntaxTester(), 'salon/no-raw-stream-url-log (no type information)', noRawStreamUrlLog, {
  valid: ["log.info('request', { url: request.url });", "log.info('play', source.mode);"],
  invalid: [
    { code: "log.info('play', { url: source.url });", errors: [leak('the logger')] },
    { code: "logger.error('failed', playbackSource.url);", errors: [leak('the logger')] },
    { code: "tx.put('history', { link: src.url });", errors: [leak('storage')] },
    { code: "log.info('trimmed', source.url.slice(0, 20));", errors: [leak('the logger')] },
    // Without types a length can't be told from text, so it is flagged too.
    { code: 'log.info(source.url.length);', errors: [leak('the logger')] },
  ],
});
