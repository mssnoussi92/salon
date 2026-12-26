import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { main, reportStyles } from './unused-styles.ts';

const UI = 'packages/ui/src';
const report = (files: Record<string, string>) =>
  reportStyles(
    new Map(Object.entries(files).map(([file, text]) => [`${UI}/${file}`, text] as const)),
  );

describe('reportStyles', () => {
  it('names the classes no code uses and the ones no stylesheet has', () => {
    const { unused, missing } = report({
      'a/a.module.css': '/* .old */ .row:global(.is-focused) .name {} .gone {} .kebab-case {}',
      'a/a.tsx': "import styles from './a.module.css';\ncx(styles.row, styles.nmae);",
      'a/b.tsx': "import other from '../a/a.module.css';\ncx(other.name, other['kebab-case']);",
      'b/a.module.css': '.gone {}',
      'b/b.tsx': "import styles from './a.module.css';\ncx(styles.gone);",
    });
    expect(unused).toEqual([`${UI}/a/a.module.css .gone`]);
    expect(missing).toEqual([`${UI}/a/a.module.css .nmae`]);
  });

  it('takes no file’s name for a class: an import or a comment that names the stylesheet', () => {
    const { missing } = report({
      'a/frame.module.css': '.row {}',
      'a/a.tsx':
        "// The rows are frame.module.css's.\nimport frame from './frame.module.css';\ncx(frame.row);",
    });
    expect(missing).toEqual([]);
  });

  it('takes a class for used when a computed name can be it', () => {
    const { unused } = report({
      'a.module.css': '.danger {} .info {} .never {} .smallWindow {} .smallDoor {}',
      'a.tsx': "import styles from './a.module.css';\ncx(styles[kind], styles[`${size}Window`]);",
      'b.tsx': 'const kinds = [\'danger\']; <Banner kind="info" />;',
    });
    expect(unused).toEqual([`${UI}/a.module.css .never`, `${UI}/a.module.css .smallDoor`]);
  });

  it('lists the tokens that no stylesheet and no code reads', () => {
    const { unreadTokens } = report({
      'styles/tokens.css': ':root { --a: 1px; --a-b: var(--a); --c: 0; --d: 0; }',
      'a.tsx': "element.style.getPropertyValue('--c');",
    });
    expect(unreadTokens).toEqual(['--a-b', '--d']);
  });
});

describe('main', () => {
  let root = '';
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  it('reads the sources, not the tests, and returns 1 when it finds a class', () => {
    root = mkdtempSync(join(tmpdir(), 'salon-unused-styles-'));
    const write = (file: string, text: string) => {
      mkdirSync(dirname(join(root, UI, file)), { recursive: true });
      writeFileSync(join(root, UI, file), text);
    };
    const out = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    write('a.module.css', '.row {}');
    write('a.test.tsx', "import styles from './a.module.css';\nstyles.row;");
    expect(main(root)).toBe(1);
    expect(out.mock.calls.join('')).toContain(`Classes no code uses: 1\n  ${UI}/a.module.css .row`);
    write('a.tsx', "import styles from './a.module.css';\nstyles.row;");
    expect(main(root)).toBe(0);
  });
});
