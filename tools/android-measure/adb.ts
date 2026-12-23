// AND-00 (never merged): adb for measure.ts and dry-run.ts. The TV's address never reaches the
// screen, a file or an error: every text that comes out of adb has it replaced by <tv>.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const PACKAGE = 'household.salon.measure';
export const TV_DIR = '/data/local/tmp/salon-measure';
export const APP_FILES = `/sdcard/Android/data/${PACKAGE}/files`;
/** Where `adb install` puts the file first; it stays there when the network drops in the middle. */
export const PUSHED = '/data/local/tmp/salon-measure.apk';

export const READERS = 'logcat.*Salon[SM]';

/** The tests' fake TV answers at once: they don't wait. */
const PACE = Number(process.env.SALON_MEASURE_PACE ?? 1);
export const sleep = (ms: number): Promise<void> =>
  new Promise((done) => setTimeout(done, ms * PACE));

const SDK_ADB = join(homedir(), 'Android/Sdk/platform-tools/adb');
const ADB = existsSync(SDK_ADB) ? SDK_ADB : 'adb';

export interface Answer {
  readonly ok: boolean;
  readonly text: string;
}

export class Adb {
  private readonly serial: string;

  constructor(serial: string) {
    this.serial = serial;
  }

  private hide(text: string): string {
    return this.serial.startsWith('emulator-')
      ? text
      : text.replaceAll(this.serial, '<tv>').replaceAll(this.serial.replace(/:\d+$/, ''), '<tv>');
  }

  /** An adb command that isn't for one device: connect, pair, disconnect. */
  host(...args: readonly string[]): Answer {
    const { status, stdout, stderr } = spawnSync(ADB, args, { encoding: 'utf8', timeout: 30_000 });
    return { ok: status === 0, text: this.hide(`${stdout}${stderr}`.trim()) };
  }

  run(args: readonly string[], timeout = 60_000): Answer {
    const { status, stdout, stderr } = spawnSync(ADB, ['-s', this.serial, ...args], {
      encoding: 'utf8',
      timeout,
      maxBuffer: 256 * 1024 * 1024,
    });
    return { ok: status === 0, text: this.hide(`${stdout}${stderr}`.trim()) };
  }

  shell(command: string, timeout = 60_000): string {
    return this.run(['shell', command], timeout).text;
  }

  /** The bytes of a command: a screenshot. */
  bytes(args: readonly string[]): Uint8Array {
    return spawnSync(ADB, ['-s', this.serial, ...args], { maxBuffer: 64 * 1024 * 1024 }).stdout;
  }

  /** True when the TV answers; over the network, tries to find it again first. */
  there(): boolean {
    if (this.run(['get-state'], 10_000).text === 'device') return true;
    if (!this.serial.startsWith('emulator-')) {
      this.host('disconnect', this.serial);
      this.host('connect', this.serial);
    }
    return this.run(['get-state'], 10_000).text === 'device';
  }

  /** Waits for a TV that doesn't answer: true when it does, false after two minutes. */
  async back(): Promise<boolean> {
    for (let tries = 0; tries < 40; tries += 1) {
      if (this.there()) return true;
      await sleep(3_000);
    }
    return false;
  }

  leave(): void {
    this.host('disconnect', this.serial);
  }

  /**
   * A signal to processes, found by their command line. Not `pkill`: started by `adb shell`,
   * Android 13's also ends its own shell, and what comes after it is never done.
   */
  signal(name: 'KILL' | 'STOP', ...patterns: readonly string[]): void {
    const found = patterns.map((pattern) => `$(pgrep -f '${pattern}')`).join(' ');
    this.shell(`for p in ${found}; do [ "$p" = $$ ] || kill -${name} "$p"; done`);
  }

  /** Ends on-tv.sh and its log readers, whatever they do. The brackets: never this command itself. */
  end(): void {
    this.signal('KILL', 'on-tv[.]sh', READERS);
  }

  /** Is on-tv.sh at work? Its log readers have the same name and don't count. */
  busy(): boolean {
    return this.shell(`ps -o ARGS -p "$(cat ${TV_DIR}/pid)" 2>/dev/null`).includes('on-tv.sh');
  }

  /**
   * The state of a part: running, stopped, done, partial (a step failed twice), or nothing. `cut`:
   * it said "running", but nothing runs any more, the TV was switched off at the plug or it started
   * again by itself.
   */
  part(name: string): string {
    const read = (): string => {
      // Anything else is adb's own complaint: the network dropped, nothing is known.
      const text = this.shell(`cat ${TV_DIR}/part${name}.state 2>/dev/null`);
      return ['running', 'stopped', 'done', 'partial'].includes(text) ? text : '';
    };
    if (read() === 'running' && !this.busy() && read() === 'running') return 'cut';
    return read();
  }
}
