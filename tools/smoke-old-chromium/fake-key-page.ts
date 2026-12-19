// Test helper, not a check: a stand-in for a browser showing the key page, shared by the GT-1 and
// GT-4 unit tests. It turns `Input.dispatchKeyEvent` parameters into what the page would log and
// answers the page expressions the checks evaluate. The real browsers are exercised by the checks.
import { PAGE_EXPRESSIONS } from './key-page.ts';
import type { DispatchKeyEventParams, KeyLogEntry } from './keys.ts';

const UA_79 =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/79.0.3945.0 Safari/537.36';

export interface FakeKeyPageOptions {
  readonly userAgent?: string;
  /** What the page's `isTrusted` says for dispatched keys (a real browser: true). */
  readonly trusted?: boolean;
  /** Lose every keyup, like a browser that never delivers the release. */
  readonly dropKeyUp?: boolean;
}

export class FakeKeyPage {
  readonly log: KeyLogEntry[] = [];
  readonly userAgent: string;
  private readonly trusted: boolean;
  private readonly dropKeyUp: boolean;

  constructor(options: FakeKeyPageOptions = {}) {
    this.userAgent = options.userAgent ?? UA_79;
    this.trusted = options.trusted ?? true;
    this.dropKeyUp = options.dropKeyUp ?? false;
  }

  /** One `Input.dispatchKeyEvent`, as Chromium reports it to the page. */
  dispatch(params: DispatchKeyEventParams): void {
    if (params.type === 'keyUp' && this.dropKeyUp) return;
    this.log.push({
      type: params.type === 'keyUp' ? 'keyup' : 'keydown',
      key: params.key ?? '',
      code: params.code ?? '',
      keyCode: params.windowsVirtualKeyCode,
      which: params.windowsVirtualKeyCode,
      isTrusted: this.trusted,
    });
  }

  /** The value of one of the key page's expressions. */
  evaluate(expression: string): unknown {
    switch (expression) {
      case PAGE_EXPRESSIONS.ready:
        return true;
      case PAGE_EXPRESSIONS.userAgent:
        return this.userAgent;
      case PAGE_EXPRESSIONS.takeLog:
        return this.log.splice(0, this.log.length);
      case PAGE_EXPRESSIONS.cspViolations:
        return 0;
      default:
        throw new Error(`the fake page can't evaluate ${expression}`);
    }
  }
}
