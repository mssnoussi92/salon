// Settings → Data and privacy → Export and Import library (US-41 AC1, AC2; 05 §4.12) in the real
// shell: where the two rows show, the box and its warning, the file handed to the downloads (its
// name, its content, its address revoked), each outcome and how it is announced, the focus that
// stays, one action at a time, a long import left behind, by keys and by a finger, and French. The
// root's service is the test-support fake; the browser's own part (a real download, a real file) is
// proved over the whole app (docs/briefs/US-41b.md). Placeholders only.
import type { ImportOutcome } from '@salon/core/app';
import { appError, type AccountId } from '@salon/core/domain';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { account, fakeAccounts } from '../accounts/test-support.tsx';
import { manualClock } from '../player/test-support.tsx';
import { backupFileName } from './backup-model.ts';
import {
  fakeBackup,
  fakeData,
  importReport,
  settle,
  startSettings,
  stopSettings,
  sync,
  type FakeBackup,
  type SettingsHarness,
  type SettingsOptions,
} from './test-support.tsx';

/** What the page asked of the browser's downloads. */
interface Download {
  readonly file: string;
  readonly address: string;
  readonly blob: Blob;
}
let downloads: Download[] = [];
let revoked: string[] = [];

beforeEach(() => {
  downloads = [];
  revoked = [];
  const blobs = new Map<string, Blob>();
  vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
    const address = `blob:salon/${String(blobs.size + 1)}`;
    blobs.set(address, blob as Blob);
    return address;
  });
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation((address) => void revoked.push(address));
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    const address = this.getAttribute('href') ?? '';
    const blob = blobs.get(address);
    if (blob !== undefined) downloads.push({ file: this.download, address, blob });
  });
});
afterEach(() => {
  stopSettings();
  vi.restoreAllMocks();
});

/** Bidi isolates dropped, no-break spaces as spaces. */
const plain = (text: string | null | undefined): string =>
  (text ?? '').replace(/[\u2066-\u2069]/g, '').replace(/[\u00a0\u202f]/g, ' ');

const dialog = (): HTMLElement | null => document.querySelector('[role="dialog"]');
const box = (): HTMLElement => {
  const found = document.querySelector<HTMLElement>('[role="checkbox"]');
  if (found === null) throw new Error('no box');
  return found;
};
const rowTexts = (): string[] =>
  [...document.querySelectorAll('button')].map((b) => plain(b.textContent));
/** What the rows' status regions say, a sentence each (the toasts' region is the shell's). */
const told = (): string[] =>
  [...document.querySelectorAll('main [role="status"] p')].map((p) => plain(p.textContent));

const picker = (): HTMLInputElement => {
  const input = document.querySelector<HTMLInputElement>('input[type="file"]');
  if (input === null) throw new Error('no file input');
  return input;
};

/**
 * The system's window closed with `file`, or with none. The input holds it as a browser's does,
 * until its value empties it; happy-dom's own holds nothing.
 */
async function choose(file?: File): Promise<void> {
  const input = picker();
  let files = file === undefined ? [] : [file];
  Object.defineProperties(input, {
    files: { configurable: true, get: () => files },
    value: {
      configurable: true,
      get: () => files.map(({ name }) => `C:\\fakepath\\${name}`).join(),
      set: () => {
        files = [];
      },
    },
  });
  sync(() => void input.dispatchEvent(new Event('change', { bubbles: true })));
  await settle();
}

const FILE = new File(['{}'], 'salon-backup-2026-12-23.json', { type: 'application/json' });

interface Started {
  readonly s: SettingsHarness;
  readonly backup: FakeBackup;
}

/** Settings on a phone, on Data and privacy's page. */
async function onPhone(options: SettingsOptions = {}, backup = fakeBackup()): Promise<Started> {
  const s = await startSettings({
    uiMode: 'touch',
    width: 412,
    open: '/settings/data',
    data: { ...fakeData(), backup },
    ...options,
  });
  return { s, backup };
}

/** A tap: the browser gives the pressed button the focus, then the click. */
function tap(s: SettingsHarness, text: string): void {
  const button = s.button(text);
  sync(() => {
    button.focus();
    button.click();
  });
}

describe('where the rows show (AC1: the phone and the desktop)', () => {
  it('first of Data and privacy on a phone and a desktop, with what each does', async () => {
    const { s } = await onPhone();
    const rows = rowTexts();
    const first = rows.findIndex((text) => text.startsWith('Export library'));
    expect(rows.slice(first, first + 4)).toEqual([
      'Export library',
      'Include accounts (contains passwords)',
      'Import library',
      expect.stringContaining('Clear catalogue cache'),
    ]);
    expect(plain(s.host.textContent)).toContain('The file names your provider’s server');
    expect(plain(s.host.textContent)).toContain('is added to this device; nothing is removed.');
    stopSettings();

    const desk = await startSettings({ data: { ...fakeData(), backup: fakeBackup() } });
    sync(() => desk.button('Data and privacy').click());
    expect(rowTexts()).toContain('Export library');
    expect(rowTexts()).toContain('Import library');
  });

  it('not in the TV’s layout, whatever the device, and its four rows are unchanged', async () => {
    const s = await startSettings({ uiMode: 'tv', data: { ...fakeData(), backup: fakeBackup() } });
    s.press('down');
    s.press('down');
    s.press('right');
    expect(s.focused()).toBe('row.clear-cache');
    expect(rowTexts().join()).not.toMatch(/Export|Import/);
    expect(document.querySelector('input[type="file"]')).toBeNull();
  });

  it('not where the root gives no such service: no library, or no file picker', async () => {
    await startSettings({
      uiMode: 'touch',
      width: 412,
      open: '/settings/data',
      data: fakeData(),
    });
    expect(rowTexts().join()).toContain('Clear catalogue cache');
    expect(rowTexts().join()).not.toMatch(/Export|Import/);
  });
});

describe('Export library', () => {
  it('makes a file named after the day, hands it to the downloads and lets its address go', async () => {
    const clock = manualClock();
    clock.advance(new Date(2026, 11, 3, 0, 5).getTime());
    const { s, backup } = await onPhone({ clock });
    tap(s, 'Export library');
    await settle();
    expect(backup.exportFile).toHaveBeenCalledExactlyOnceWith({ accounts: false });
    expect(downloads).toHaveLength(1);
    const [download] = downloads;
    expect(download?.file).toBe('salon-backup-2026-12-03.json');
    expect(download?.blob.type).toBe('application/json');
    expect(await download?.blob.text()).toBe('{"format":"salon-export"}');
    expect(told()).toEqual([
      'salon-backup-2026-12-03.json is ready, with 12 favourites and 5 titles started or watched. Look for it in your downloads.',
    ]);
    expect(s.active()).toBe(s.button('Export library'));
    expect(document.querySelector('a[download]')).toBeNull();
    // Safari reads the address after its own question: a minute, then it is gone.
    clock.advance(59_000);
    expect(revoked).toEqual([]);
    clock.advance(1_000);
    expect(revoked).toEqual([download?.address]);
  });

  it('the address goes even when Settings was left meanwhile', async () => {
    const clock = manualClock();
    const { s } = await onPhone({ clock });
    tap(s, 'Export library');
    await settle();
    await s.open('/home');
    clock.advance(60_000);
    expect(revoked).toHaveLength(1);
  });

  it('the box is off at each opening; ticked, it warns, and the file has the accounts', async () => {
    const { s, backup } = await onPhone();
    expect(box().getAttribute('aria-checked')).toBe('false');
    expect(told()).toEqual([]);
    sync(() => box().click());
    expect(box().getAttribute('aria-checked')).toBe('true');
    expect(told()).toEqual([
      'Anyone who opens the file can read your passwords. Don’t send it to anyone, and delete it once it is imported.',
    ]);
    tap(s, 'Export library');
    await settle();
    expect(backup.exportFile).toHaveBeenLastCalledWith({ accounts: true });
    expect(told()[1]).toContain('5 titles started or watched and 1 account.');
    await s.open('/home');
    await s.open('/settings/data');
    expect(box().getAttribute('aria-checked')).toBe('false');
    expect(told()).toEqual([]);
  });

  it('a file with the accounts says so in its name; one asked for them that has none does not', async () => {
    const clock = manualClock();
    clock.advance(new Date(2026, 11, 3).getTime());
    const { s, backup } = await onPhone({ clock });
    sync(() => box().click());
    tap(s, 'Export library');
    await settle();
    expect(told()[1]).toContain('salon-backup-with-passwords-2026-12-03.json is ready');
    const made = await backup.exportFile({ accounts: true });
    backup.exportFile.mockResolvedValue({ ...made, accounts: 0 });
    tap(s, 'Export library');
    await settle();
    expect(downloads.map(({ file }) => file)).toEqual([
      'salon-backup-with-passwords-2026-12-03.json',
      'salon-backup-2026-12-03.json',
    ]);
  });

  it('ticking or unticking takes the last outcome away, and says nothing in its place', async () => {
    const { s } = await onPhone();
    const [warning, outcome] = document.querySelectorAll('main [role="status"]');
    tap(s, 'Export library');
    await settle();
    expect(plain(outcome?.textContent)).toContain('is ready, with 12 favourites');
    // Ticked: the warning is what a screen reader hears; the other region is there, with nothing.
    sync(() => box().click());
    expect(plain(warning?.textContent)).toContain('can read your passwords');
    expect(outcome?.isConnected).toBe(true);
    expect(outcome?.childNodes).toHaveLength(0);
    // Unticked, the file with the accounts is no longer spoken of: both are empty.
    tap(s, 'Export library');
    await settle();
    expect(plain(outcome?.textContent)).toContain('and 1 account.');
    sync(() => box().click());
    for (const region of [warning, outcome]) {
      expect(region?.isConnected).toBe(true);
      expect(region?.childNodes).toHaveLength(0);
    }
    expect(s.toasts()).toEqual([]);
  });

  it('the box turned while a file is being made: its outcome is a toast, not a line under the box', async () => {
    const backup = fakeBackup();
    const made = await backup.exportFile();
    let finish: (file: typeof made) => void = () => undefined;
    backup.exportFile.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const { s } = await onPhone({}, backup);
    tap(s, 'Export library');
    sync(() => box().click());
    finish(made);
    await settle();
    expect(told()).toEqual([expect.stringContaining('can read your passwords')]);
    expect(s.toasts().map(plain)).toEqual([
      expect.stringMatching(/^salon-backup-[\d-]+\.json is ready, with 12 favourites/),
    ]);
  });

  it('a failed one says why in a dialog, and downloads nothing', async () => {
    const backup = fakeBackup();
    backup.exportFile.mockRejectedValue(new Error('the library is closed'));
    const { s } = await onPhone({}, backup);
    tap(s, 'Export library');
    await settle();
    expect(dialog()?.querySelector('h2')?.textContent).toBe('Couldn’t export');
    expect(dialog()?.textContent).toContain('UNKNOWN · export');
    expect(downloads).toEqual([]);
    expect(told()).toEqual([]);
    sync(() => s.button('OK').click());
    expect(dialog()).toBeNull();
    expect(rowTexts().join()).not.toContain('Exporting…');
  });
});

describe('Import library', () => {
  it('opens the system’s window for a .json file; closed with none, nothing changes', async () => {
    const { s, backup } = await onPhone();
    const opened = vi.spyOn(picker(), 'click').mockImplementation(() => undefined);
    tap(s, 'Import library');
    expect(opened).toHaveBeenCalledOnce();
    expect(picker().accept).toBe('.json,application/json');
    // Reached through the row alone: neither Tab nor a screen reader finds it.
    expect(picker().tabIndex).toBe(-1);
    expect(picker().getAttribute('aria-hidden')).toBe('true');
    await choose();
    expect(backup.importFile).not.toHaveBeenCalled();
    expect(told()).toEqual([]);
    expect(s.active()).toBe(s.button('Import library'));
  });

  it('says what came in, in a status region that was there before, the focus on the row', async () => {
    const { s, backup } = await onPhone();
    const regions = [...document.querySelectorAll('main [role="status"]')];
    expect(regions).toHaveLength(3);
    vi.spyOn(picker(), 'click').mockImplementation(() => undefined);
    tap(s, 'Import library');
    await choose(FILE);
    expect(backup.importFile).toHaveBeenCalledExactlyOnceWith(FILE);
    expect(told()).toEqual(['Added 12 favourites and 5 resume points.']);
    expect(plain(regions[2]?.textContent)).toBe('Added 12 favourites and 5 resume points.');
    expect(s.active()).toBe(s.button('Import library'));
    expect(dialog()).toBeNull();
    // Emptied once the file was taken: the browser says `change` again for the same one.
    expect(picker().value).toBe('');
    backup.importFile.mockResolvedValue({ kind: 'imported', report: importReport() });
    await choose(FILE);
    expect(told()).toEqual(['Nothing new in this file.']);
  });

  it('a file that isn’t Salon’s, or is too big, is told under the row, not as an error', async () => {
    const backup = fakeBackup();
    const { s } = await onPhone({}, backup);
    backup.importFile.mockResolvedValue({ kind: 'refused', why: 'not-salon' });
    await choose(new File(['x'], 'holiday.jpg', { type: 'image/jpeg' }));
    expect(told()).toEqual(['This file isn’t a Salon backup. Nothing was changed.']);
    backup.importFile.mockResolvedValue({ kind: 'refused', why: 'too-large' });
    await choose(FILE);
    expect(told()[0]).toContain('over 5 MB');
    expect(dialog()).toBeNull();
    expect(plain(s.host.textContent)).not.toContain('holiday');
  });

  it('a failed one says why in a dialog; a full storage in its own words', async () => {
    const backup = fakeBackup();
    backup.importFile.mockResolvedValue({
      kind: 'failed',
      error: appError('STORAGE_FULL', 'import'),
    });
    await onPhone({}, backup);
    await choose(FILE);
    expect(dialog()?.textContent).toContain('STORAGE_FULL · import');
    expect(told()).toEqual([]);
  });

  it('another password: this device keeps its own, and Replace details opens its form', async () => {
    const [, second] = [account(1), account(2, { nickname: 'Guest room' })];
    const guest: AccountId = second.id;
    const backup = fakeBackup();
    backup.importFile.mockResolvedValue({
      kind: 'imported',
      report: importReport({
        accounts: { added: [], same: 1, otherPassword: [guest], opened: null, openError: null },
      }),
    });
    const accounts = fakeAccounts([account(1, { isActive: true }), second]);
    const { s } = await onPhone({ data: { ...fakeData(accounts), backup } }, backup);
    await choose(FILE);
    expect(told()).toEqual([
      'Nothing new in this file.',
      '“Guest room” has another password in the file. This device keeps its own.',
    ]);
    const went = vi.spyOn(s.shell.context.navigation, 'navigate');
    sync(() => s.button('Replace details of').click());
    expect(went).toHaveBeenCalledExactlyOnceWith(`/accounts/${guest}/replace`);
  });

  it('an account that came and didn’t open: the counts under the row, the reason in a dialog', async () => {
    const added = account(3, { nickname: 'Cabin' }).id;
    const backup = fakeBackup();
    backup.importFile.mockResolvedValue({
      kind: 'imported',
      report: importReport({
        accounts: {
          added: [added],
          same: 0,
          otherPassword: [],
          opened: null,
          openError: appError('PROVIDER_UNREACHABLE', 'check-account'),
        },
      }),
    });
    await onPhone({}, backup);
    await choose(FILE);
    expect(told()).toEqual(['Added 1 account.']);
    expect(dialog()?.textContent).toContain('PROVIDER_UNREACHABLE · check-account');
  });
});

describe('one action at a time, with the section’s others', () => {
  /** An import that ends when the test says so. */
  function slowImport() {
    let finish: (outcome: ImportOutcome) => void = () => undefined;
    const backup = fakeBackup();
    backup.importFile.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    return { backup, finish: (outcome: ImportOutcome) => sync(() => finish(outcome)) };
  }
  const DONE: ImportOutcome = { kind: 'imported', report: importReport({ favourites: 2 }) };

  it('the row that runs says so; the others do nothing until it ends', async () => {
    const { backup, finish } = slowImport();
    const { s } = await onPhone({}, backup);
    const opened = vi.spyOn(picker(), 'click').mockImplementation(() => undefined);
    await choose(FILE);
    expect(s.button('Import library').textContent).toContain('Importing…');
    tap(s, 'Import library');
    tap(s, 'Export library');
    await settle();
    expect(opened).not.toHaveBeenCalled();
    expect(backup.exportFile).not.toHaveBeenCalled();
    tap(s, 'Clear watch progress');
    expect(dialog()).toBeNull();
    finish(DONE);
    await settle();
    expect(s.button('Import library').textContent).not.toContain('Importing…');
    expect(told()).toEqual(['Added 2 favourites.']);
    tap(s, 'Clear watch progress');
    expect(dialog()).not.toBeNull();
  });

  it('left meanwhile, it goes on: the outcome is a toast, and Settings still says it runs', async () => {
    const { backup, finish } = slowImport();
    const { s } = await onPhone({}, backup);
    await choose(FILE);
    await s.open('/home');
    await s.open('/settings/data');
    expect(s.button('Import library').textContent).toContain('Importing…');
    tap(s, 'Export library');
    expect(backup.exportFile).not.toHaveBeenCalled();
    finish(DONE);
    await settle();
    expect(s.toasts().map(plain)).toEqual(['Added 2 favourites.']);
    expect(s.button('Import library').textContent).not.toContain('Importing…');
    // The next one works.
    tap(s, 'Export library');
    await settle();
    expect(backup.exportFile).toHaveBeenCalledOnce();
  });

  it('left meanwhile and failed: a toast too, never a dialog over another screen', async () => {
    const { backup, finish } = slowImport();
    const { s } = await onPhone({}, backup);
    await choose(FILE);
    await s.open('/home');
    finish({ kind: 'failed', error: appError('UNKNOWN', 'import') });
    await settle();
    expect(dialog()).toBeNull();
    expect(s.toasts()).toEqual(['Couldn’t import']);
  });
});

describe('by keys on the desktop, and in French', () => {
  it('Down walks the row, its box, then Import; OK ticks the box and exports', async () => {
    const backup = fakeBackup();
    const s = await startSettings({ data: { ...fakeData(), backup } });
    s.press('down');
    s.press('down');
    s.press('right');
    expect(s.focused()).toBe('row.export');
    s.press('down');
    expect(s.focused()).toBe('row.export.accounts');
    s.press('ok');
    expect(box().getAttribute('aria-checked')).toBe('true');
    expect(s.focused()).toBe('row.export.accounts');
    s.press('down');
    expect(s.focused()).toBe('row.import');
    const opened = vi.spyOn(picker(), 'click').mockImplementation(() => undefined);
    s.press('ok');
    expect(opened).toHaveBeenCalledOnce();
    s.press('down');
    expect(s.focused()).toBe('row.clear-cache');
    s.press('up');
    s.press('up');
    s.press('up');
    s.press('ok');
    await settle();
    expect(backup.exportFile).toHaveBeenCalledExactlyOnceWith({ accounts: true });
    expect(s.focused()).toBe('row.export');
    s.press('left');
    expect(s.focused()).toBe('section.data');
  });

  it('French: the rows, the warning and what came in', async () => {
    await onPhone({ locale: 'fr-FR' });
    const rows = rowTexts();
    expect(rows).toContain('Exporter la bibliothèque');
    expect(rows).toContain('Inclure les comptes (contient les mots de passe)');
    expect(rows).toContain('Importer une bibliothèque');
    sync(() => box().click());
    expect(told()).toEqual([
      'Toute personne qui ouvre ce fichier peut lire vos mots de passe. Ne l’envoyez à personne. Après l’import, supprimez le fichier.',
    ]);
    await choose(FILE);
    expect(told()[1]).toBe('Salon a ajouté 12 favoris et 5 points de reprise.');
  });
});

describe('the file’s name', () => {
  it('is the day on this device’s calendar and whether it holds passwords, nothing else', () => {
    const at = new Date(2027, 0, 9, 23, 59).getTime();
    expect(backupFileName(at, false)).toBe('salon-backup-2027-01-09.json');
    expect(backupFileName(at, true)).toBe('salon-backup-with-passwords-2027-01-09.json');
  });
});
