import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkCategoryTagger, main } from './check-category-tagger.ts';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'salon-tagger-'));
  mkdirSync(join(dir, 'assets'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  vi.restoreAllMocks();
});

const PART = 'assets/category-tagger-AbC1.js';
const write = (file: string, text: string): void => {
  writeFileSync(join(dir, file), text);
};
/** A part as Vite writes one: a script that leaves a tagger on the worker's scope. */
const partThat = (tag: string): string =>
  `(function(){const load=()=>Promise.resolve(${tag});Object.assign(self,{salonCategoryTagger:{version:2,load}})})();`;
const TAGS = "(list)=>list.map((one)=>({...one,langTags:['fr'],about:{themes:['comedy']}}))";

describe('checkCategoryTagger', () => {
  it('runs the part that the data worker names', async () => {
    write(PART, partThat(TAGS));
    write('assets/data-worker-x.js', 'importScripts("/r/1/assets/category-tagger-AbC1.js")');
    expect(await checkCategoryTagger(dir)).toEqual([]);
  });

  it('refuses a build without it, or with two', async () => {
    expect(await checkCategoryTagger(dir)).toEqual([expect.stringMatching(/^0 files/)]);
    write(PART, partThat(TAGS));
    write('assets/category-tagger-DeF2.js', partThat(TAGS));
    expect(await checkCategoryTagger(dir)).toEqual([expect.stringMatching(/^2 files/)]);
  });

  it.each([
    ['', "the data worker doesn't name it"],
    ['const tagger = 1;', 'it leaves no tagger on the global scope'],
    [partThat("(list)=>list.map((one)=>({...one,about:{themes:['comedy']}}))"), "it doesn't tag"],
    [partThat("(list)=>list.map((one)=>({...one,langTags:['fr']}))"), "it doesn't say what"],
    ['import.meta.url;', 'import.meta'],
    ['window.x = 1;', 'window is not defined'],
  ])('refuses a part that is %j: %s', async (text, why) => {
    write(PART, text === '' ? partThat(TAGS) : text);
    write('assets/data-worker-x.js', text === '' ? 'nothing' : 'category-tagger-AbC1.js');
    expect(await checkCategoryTagger(dir)).toEqual([expect.stringContaining(why)]);
  });

  it('main says so with its exit code', async () => {
    const out = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    const err = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    expect(await main([dir, dir])).toBe(2);
    expect(await main([dir])).toBe(1);
    expect(err).toHaveBeenCalledWith(expect.stringContaining('0 files'));
    write(PART, partThat(TAGS));
    write('assets/data-worker-x.js', 'category-tagger-AbC1.js');
    expect(await main([dir])).toBe(0);
    expect(out).toHaveBeenCalledWith(expect.stringContaining('tags a category'));
  });
});
