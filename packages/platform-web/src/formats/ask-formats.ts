// What this browser says it plays (US-52b; DIAG-05): the three ways a page can ask, for each check
// of core/capabilities (`FORMAT_CHECKS`). It plays nothing, sends nothing and makes no `<video>`:
// `canPlayType` is the DeviceInfo's, whose detached element is there since the start.
//
// Every answer may be missing on some device, and Diagnostics then says "Not known": an API that
// isn't there, one that throws (Chromium 79 does for a type it can't read), and a promise that
// never settles are all no answer. `navigator.mediaCapabilities` needs no secure context: it answers
// on plain HTTP in Chromium 79, 158 and 159 (UNVERIFIED on the TVs, the Fold and Safari).
import type { FormatAnswer, FormatCheck } from '@salon/core/capabilities';
import type { Clock, DeviceInfo } from '@salon/core/ports';
import { supportsMediaType } from '../engines/hlsjs-factory.ts';

/** How long `decodingInfo` may take: it asks the system, and the lines wait for it. */
export const DECODING_WAIT_MS = 1000;

export interface FormatScope {
  readonly device: Pick<DeviceInfo, 'canPlayType'>;
  /** The page's window and navigator: looked up by name, because not every device has the APIs. */
  readonly window: object;
  readonly navigator: object;
  readonly clock: Pick<Clock, 'after'>;
}

type Decoding = NonNullable<FormatAnswer['decoding']>;

/** `run`'s answer, or undefined when it throws. */
function attempt<T>(run: () => T): T | undefined {
  try {
    return run();
  } catch {
    return undefined;
  }
}

const STRENGTH = ['', 'maybe', 'probably'] as const;

/** The strongest of the element's answers to the check's types. */
function elementSays(check: FormatCheck, device: FormatScope['device']): FormatAnswer['element'] {
  const answers = check.types.map((type) => attempt(() => device.canPlayType(type)));
  return [...STRENGTH].reverse().find((answer) => answers.includes(answer));
}

/** What `decodingInfo` resolved to, read field by field. */
function decodingOf(value: unknown): Decoding | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const has = (name: keyof Decoding): boolean => Reflect.get(value, name) === true;
  if (typeof Reflect.get(value, 'supported') !== 'boolean') return undefined;
  return {
    supported: has('supported'),
    smooth: has('smooth'),
    powerEfficient: has('powerEfficient'),
  };
}

function decodingSays(check: FormatCheck, scope: FormatScope): Promise<Decoding | undefined> {
  const { size, types } = check;
  const api: unknown = Reflect.get(scope.navigator, 'mediaCapabilities');
  if (size === undefined || typeof api !== 'object' || api === null) {
    return Promise.resolve(undefined);
  }
  const ask: unknown = Reflect.get(api, 'decodingInfo');
  if (typeof ask !== 'function') return Promise.resolve(undefined);
  const config = { type: 'file', video: { contentType: types[0], ...size } };
  return new Promise((resolve) => {
    const cancel = scope.clock.after(DECODING_WAIT_MS, () => resolve(undefined));
    const settle = (value: unknown): void => {
      cancel();
      resolve(decodingOf(value));
    };
    Promise.resolve(attempt((): unknown => Reflect.apply(ask, api, [config]))).then(settle, () =>
      settle(undefined),
    );
  });
}

/** The browser's answers, in the checks' order. Never rejects. */
export function askFormats(
  checks: readonly FormatCheck[],
  scope: FormatScope,
): Promise<readonly FormatAnswer[]> {
  return Promise.all(
    checks.map(async (check): Promise<FormatAnswer> => {
      const element = elementSays(check, scope.device);
      const mse = supportsMediaType(scope.window, check.types[0] ?? '');
      const decoding = await decodingSays(check, scope);
      return {
        ...(element === undefined ? {} : { element }),
        ...(mse === undefined ? {} : { mse }),
        ...(decoding === undefined ? {} : { decoding }),
      };
    }),
  );
}
