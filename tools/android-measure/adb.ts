// AND-00 (never merged): adb for measure.ts and dry-run.ts. The TV's address never reaches the
// screen, a file or an error: every text that comes out of adb has it replaced by <tv>.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const PACKAGE = 'household.salon.measure';
export const TV_DIR = '/data/local/tmp/salon-measure';
export const APP_FILES = `/sdcard/Android/data/${PACKAGE}/files`;

export const sleep = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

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

  /** Runs a part of on-tv.sh and waits for its end; `false` when the shell was cut or it failed. */
  follow(command: string): Promise<boolean> {
    return new Promise((done) => {
      const child = spawn(ADB, ['-s', this.serial, 'shell', command], { stdio: 'ignore' });
      child.on('exit', (code) => done(code === 0));
      child.on('error', () => done(false));
    });
  }

  /** The state of a part, as on-tv.sh writes it: running, stopped, done, or nothing. */
  part(name: string): string {
    return this.shell(`cat ${TV_DIR}/part${name}.state 2>/dev/null`);
  }
}
