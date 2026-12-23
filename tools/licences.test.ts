// tools/licences (US-54): which npm packages a bundle holds, what each declares, and the list the
// web build writes for About. Every package, name and address here is made up.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Rolldown } from 'vite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  copyrightLines,
  declaredLicence,
  LICENCES_FILE,
  licenceList,
  licenceListProblem,
  licences,
  packageRoot,
  readEntry,
  type LicenceEntry,
} from './licences.ts';
import { scanText } from './sec08-scan.ts';

const STORE = '/srv/app/node_modules/.pnpm';

describe('packageRoot', () => {
  it.each([
    [`${STORE}/some-lib@1.2.3/node_modules/some-lib/dist/index.mjs`, 'some-lib'],
    [`${STORE}/some-lib@1.2.3/node_modules/some-lib/hooks/dist/hooks.mjs`, 'some-lib'],
    [`${STORE}/@scope+kit@2.0.0/node_modules/@scope/kit/index.js`, '@scope/kit'],
    [`${STORE}/player@1.0.0/node_modules/player/dist/player.worker.js?url`, 'player'],
    ['/srv/app/node_modules/plain-lib/index.js', 'plain-lib'],
  ])('%s → %s', (id, name) => {
    expect(packageRoot(id)?.endsWith(`/node_modules/${name}`)).toBe(true);
  });

  it.each([
    ['the app’s own code', '/srv/app/packages/ui/src/index.ts'],
    ['a virtual module', '\0vite/preload-helper.js'],
    ['a virtual module in a package', `\0${STORE}/some-lib@1.2.3/node_modules/some-lib/x.js`],
    ['the store itself', `${STORE}/some-lib@1.2.3`],
    ['a scope without a name', '/srv/app/node_modules/@scope'],
  ])('none for %s', (_name, id) => {
    expect(packageRoot(id)).toBeUndefined();
  });

  it('reads Windows paths too', () => {
    expect(packageRoot('C:\\app\\node_modules\\some-lib\\index.js')).toBe(
      'C:/app/node_modules/some-lib',
    );
  });
});

describe('declaredLicence', () => {
  it.each([
    [{ license: 'MIT' }, 'MIT'],
    [{ license: ' (MIT OR Apache-2.0) ' }, '(MIT OR Apache-2.0)'],
    [{ license: { type: 'ISC' } }, 'ISC'],
    [{ licenses: [{ type: 'MIT' }, { type: 'Apache-2.0' }] }, 'MIT OR Apache-2.0'],
    [{ license: '' }, undefined],
    [{ licenses: [] }, undefined],
    [{}, undefined],
  ])('%j → %s', (manifest, licence) => {
    expect(declaredLicence(manifest)).toBe(licence);
  });
});

describe('copyrightLines', () => {
  it('keeps the copyright lines without their e-mail addresses and URLs', () => {
    const text = [
      'The MIT License (MIT)',
      '',
      'Copyright (c) 2015-present A. Author <author@example.com>',
      'Copyright (c) 2017 Some Company (http://www.example.com)',
      '(c) 2019 B. Author, https://example.org/b,',
      '© 2020 C. Author (c@example.net)',
      'Permission is hereby granted, free of charge, to any person obtaining a copy',
      'The above copyright notice and this permission notice shall be included in all',
      'COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY',
      'Copyright notice: none',
      'Copyright [yyyy] [name of copyright owner]',
      'Copyright (c) 2015-present A. Author',
    ].join('\n');
    expect(copyrightLines(text)).toEqual([
      'Copyright (c) 2015-present A. Author',
      'Copyright (c) 2017 Some Company',
      '(c) 2019 B. Author',
      '© 2020 C. Author',
    ]);
  });

  it('reads Windows line ends', () => {
    expect(copyrightLines('ISC License\r\nCopyright (c) 2016, A. Author\r\n')).toEqual([
      'Copyright (c) 2016, A. Author',
    ]);
  });
});

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'salon-licences-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** A package folder with its package.json and other files. */
function pkg(name: string, manifest: Record<string, unknown>, files: Record<string, string> = {}) {
  const root = join(dir, 'node_modules', name);
  mkdirSync(root, { recursive: true });
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name, ...manifest }));
  for (const [file, text] of Object.entries(files)) writeFileSync(join(root, file), text);
  return root;
}

describe('readEntry', () => {
  it('reads the name, version, licence and the copyright lines of every licence file', () => {
    const root = pkg(
      'some-lib',
      { version: '1.2.3', license: 'Apache-2.0' },
      {
        LICENSE: 'Copyright (c) 2017 Some Company (http://www.example.com)\nLicensed under…',
        'NOTICE.txt': 'Copyright (c) 2013 Other Company\nCopyright (c) 2017 Some Company',
        'README.md': 'Copyright (c) nobody: not a licence file',
        'licence-header.js': 'Copyright (c) not a licence file either',
      },
    );
    mkdirSync(join(root, 'LICENSES'));
    expect(readEntry(root)).toEqual({
      name: 'some-lib',
      version: '1.2.3',
      license: 'Apache-2.0',
      copyright: ['Copyright (c) 2017 Some Company', 'Copyright (c) 2013 Other Company'],
    });
  });

  it('has no copyright lines without a licence file', () => {
    const root = pkg('bare-lib', { version: '0.1.0', license: 'MIT' });
    expect(readEntry(root)?.copyright).toEqual([]);
  });

  it('skips a private package: the app’s own', () => {
    expect(readEntry(pkg('@salon/ui', { version: '0.0.0', private: true }))).toBeUndefined();
  });

  it('fails the build for a package that declares no licence (docs/04 §8)', () => {
    const root = pkg('mystery-lib', { version: '1.0.0' });
    expect(() => readEntry(root)).toThrow(/mystery-lib@1\.0\.0 declares no licence/);
  });

  it('fails the build for a package.json without a version', () => {
    expect(() => readEntry(pkg('odd-lib', { license: 'MIT' }))).toThrow(/no name or version/);
  });
});

const entry = (name: string, version = '1.0.0'): LicenceEntry => ({
  name,
  version,
  license: 'MIT',
  copyright: [],
});

describe('licenceList', () => {
  it('lists each package once per version, by name then version', () => {
    const entries: Record<string, LicenceEntry | undefined> = {
      '/a': entry('zeta'),
      '/b': entry('alpha', '2.0.0'),
      '/c': entry('alpha', '10.0.0'),
      '/d': entry('zeta'),
      '/e': undefined,
    };
    const read = vi.fn((root: string) => entries[root]);
    const list = licenceList(['/a', '/b', '/c', '/d', '/e', '/a'], read);
    expect(list.packages.map((p) => `${p.name}@${p.version}`)).toEqual([
      'alpha@10.0.0',
      'alpha@2.0.0',
      'zeta@1.0.0',
    ]);
    expect(read).toHaveBeenCalledTimes(5);
  });
});

/** A bundle as Vite hands it to `generateBundle`: chunks with their modules, and an asset. */
function bundle(...moduleIds: string[][]): Rolldown.OutputBundle {
  const files: Record<string, unknown> = { 'logo.svg': { type: 'asset', fileName: 'logo.svg' } };
  moduleIds.forEach((ids, index) => {
    files[`chunk-${String(index)}.js`] = { type: 'chunk', moduleIds: ids };
  });
  return files as Rolldown.OutputBundle;
}

type Generate = (
  this: unknown,
  options: unknown,
  bundle: Rolldown.OutputBundle,
  write: boolean,
) => void;

describe('licences (the Vite plugin)', () => {
  it('writes every package of the worker’s and the app’s chunks to assets/licences.json', () => {
    const roots: Record<string, LicenceEntry | undefined> = {
      [`${STORE}/lib-a@1.0.0/node_modules/lib-a`]: entry('lib-a'),
      [`${STORE}/lib-b@2.0.0/node_modules/lib-b`]: entry('lib-b', '2.0.0'),
      [`${STORE}/lib-c@3.0.0/node_modules/lib-c`]: entry('lib-c', '3.0.0'),
    };
    const read = vi.fn((root: string) => roots[root]);
    const { plugin, worker } = licences(read);
    const workerPlugin = worker();
    expect(plugin.apply).toBe('build');
    expect(workerPlugin.apply).toBe('build');
    const emitFile = vi.fn();
    (workerPlugin.generateBundle as Generate).call(
      { emitFile },
      {},
      bundle([`${STORE}/lib-b@2.0.0/node_modules/lib-b/index.js`, '/srv/app/apps/web/worker.ts']),
      false,
    );
    expect(emitFile).not.toHaveBeenCalled();
    (plugin.generateBundle as Generate).call(
      { emitFile },
      {},
      bundle(
        ['\0vite/preload-helper.js', `${STORE}/lib-a@1.0.0/node_modules/lib-a/dist/a.mjs`],
        [
          `${STORE}/lib-c@3.0.0/node_modules/lib-c/c.js`,
          `${STORE}/lib-a@1.0.0/node_modules/lib-a/x.js`,
        ],
      ),
      false,
    );
    expect(emitFile).toHaveBeenCalledOnce();
    const [file] = emitFile.mock.calls[0] as [{ type: string; fileName: string; source: string }];
    expect(file.type).toBe('asset');
    expect(file.fileName).toBe(LICENCES_FILE);
    const list = JSON.parse(file.source) as unknown;
    expect(list).toEqual({
      packages: [entry('lib-a'), entry('lib-b', '2.0.0'), entry('lib-c', '3.0.0')],
    });
    expect(licenceListProblem(list)).toBeUndefined();
  });

  it('lists the font when the build ships one, with its copyright line and no address (UI-13a)', () => {
    const emitFile = vi.fn();
    const { plugin } = licences(() => entry('lib-a'));
    const files = bundle([`${STORE}/lib-a@1.0.0/node_modules/lib-a/a.js`]);
    files['assets/salon-latin.woff2'] = { type: 'asset' } as Rolldown.OutputAsset;
    (plugin.generateBundle as Generate).call({ emitFile }, {}, files, false);
    const [file] = emitFile.mock.calls[0] as [{ source: string }];
    expect(scanText(file.source, 'dist')).toEqual([]);
    expect(JSON.parse(file.source)).toEqual({
      packages: [
        {
          name: 'Rubik',
          version: '2.300',
          license: 'OFL-1.1',
          copyright: ['Copyright 2015 The Rubik Project Authors'],
        },
        entry('lib-a'),
      ],
    });
  });

  it('writes a list SEC-08 passes from licence files full of addresses', () => {
    // Hosts off SEC-08's allowlist, put together at run time so that the repository scan (OD-12)
    // never reads a planted address in this file.
    const host = ['author-site', 'com'].join('.');
    const licence = [
      `Copyright (c) 2020 A. Author <${['author', host].join('@')}> (https://www.${host})`,
      `Copyright (c) 2021 Other Author, ${['other', host].join('@')}`,
    ].join('\n');
    expect(scanText(licence, 'dist').map((hit) => hit.rule)).toEqual(['host', 'host', 'host']);
    const root = pkg(
      'noisy-lib',
      { version: '4.5.6', license: 'MIT', repository: `https://${host}/noisy/lib` },
      { LICENSE: licence },
    );
    const list = JSON.stringify(licenceList([root]));
    expect(scanText(list, 'dist')).toEqual([]);
    expect(JSON.parse(list)).toEqual({
      packages: [
        {
          name: 'noisy-lib',
          version: '4.5.6',
          license: 'MIT',
          copyright: ['Copyright (c) 2020 A. Author', 'Copyright (c) 2021 Other Author'],
        },
      ],
    });
  });
});
