// An index file's items, and the account's host taken out of them (CMP-03a; US-37 AC4: "The index
// contains no credentials"). Invented names only.
import {
  sourceKeyOf,
  type CatalogueKind,
  type ItemSummary,
  type SourceKey,
} from '@salon/core/domain';
import { SOURCE_HOST } from '@salon/core/search';
import { describe, expect, it } from 'vitest';
import { hostHider, itemOf, rowOf, withoutHost } from './rows.ts';

const FULL: ItemSummary = {
  kind: 'live',
  id: '1001',
  name: 'FR: Brivo Tena HD',
  title: 'Brivo Tena',
  year: 2019,
  image: 'http://images.example/1.png',
  rating: 7.5,
  addedAt: 1_700_000_000_000,
  categoryIds: ['7', '12'],
  container: 'ts',
  adult: false,
  num: 0,
  epgChannelId: 'brivo.example',
  archiveDays: 3,
};
const BARE: ItemSummary = {
  kind: 'movie',
  id: '2',
  name: 'Le Phare',
  title: 'Le Phare',
  categoryIds: [],
};

describe('a row', () => {
  it.each<[CatalogueKind, ItemSummary]>([
    ['live', FULL],
    ['movie', BARE],
  ])('gives the item back as it was, through JSON: %s', (kind, item) => {
    const row = JSON.parse(JSON.stringify(rowOf(kind, item))) as ReturnType<typeof rowOf>;
    expect(itemOf(row)).toStrictEqual(item);
  });

  it('writes a title that is the name once', () => {
    expect(JSON.stringify(rowOf('movie', BARE)).split('Le Phare')).toHaveLength(2);
  });
});

const hostHiderOf = (host: string) =>
  hostHider(sourceKeyOf('xtream', { scheme: 'http', host, port: 8080 }));

describe('hostHider', () => {
  const hide = hostHiderOf('provider.example');

  it.each([
    ['its logos', 'http://provider.example:8080/a.png', 'http://source.invalid:8080/a.png'],
    ['a name before it', 'http://img.provider.example/a.png', 'http://img.source.invalid/a.png'],
    ['any case', 'http://Provider.Example/a.png', 'http://source.invalid/a.png'],
    ['a title that is an advertisement', '## PROVIDER.EXAMPLE ##', '## source.invalid ##'],
    ['each of two', 'provider.example provider.example.', 'source.invalid source.invalid.'],
  ])('takes out %s', (_, text, expected) => {
    expect(hide(text)).toBe(expected);
  });

  it.each([
    'http://images.example/a.png',
    'http://myprovider.example/a.png',
    'http://provider.example.org/a.png',
    'http://img.example/r?url=http%3A%2F%2Fmyprovider.example%2Fa.png',
    'http://img.example/r?url=http%3A%2F%2Fdeprovider.example%2Fa.png',
    'http://img.example/r?url=http%3A%2F%2Fprovider.example.org%2Fa.png',
    'provider example',
    'providerxexample',
  ])('leaves another host, and what only looks like it: %s', (text) => {
    expect(hide(text)).toBe(text);
  });

  it('takes it out of an address inside another one, encoded once or more', () => {
    let inner = 'http://provider.example:8080/a.png';
    let hidden = 'http://source.invalid:8080/a.png';
    for (let times = 1; times <= 3; times += 1) {
      inner = encodeURIComponent(inner);
      hidden = encodeURIComponent(hidden);
      expect(hide(`http://img.example/r?url=${inner}`)).toBe(`http://img.example/r?url=${hidden}`);
    }
    expect(hide('r?url=http%3a%2f%2fprovider.example%2fa')).toBe(
      'r?url=http%3a%2f%2fsource.invalid%2fa',
    );
    expect(hide('r?url=http%3A%2F%2Fimg.provider.example%2Fa')).toBe(
      'r?url=http%3A%2F%2Fimg.source.invalid%2Fa',
    );
  });

  it('takes an address out as a whole', () => {
    const four = hostHiderOf('192.0.2.1');
    expect(four('http://192.0.2.1:8080/a.png')).toBe('http://source.invalid:8080/a.png');
    expect(four('http://192.0.2.10/a.png')).toBe('http://192.0.2.10/a.png');
    expect(four('r?url=http%3A%2F%2F192.0.2.1%3A8080')).toBe(
      'r?url=http%3A%2F%2Fsource.invalid%3A8080',
    );
  });

  it('leaves a name that never resolves, and that no text already hidden loses', () => {
    expect(SOURCE_HOST.endsWith('.invalid')).toBe(true);
    expect(hide(hide('http://provider.example/a.png'))).toBe('http://source.invalid/a.png');
  });

  it('refuses what is no source key', () => {
    expect(() => hostHider('provider.example' as SourceKey)).toThrow(RangeError);
  });

  it('is applied to every text of an item', () => {
    const texts = {
      name: 'a provider.example',
      title: 'b provider.example',
      image: 'http://provider.example/c.png',
      epgChannelId: 'd.provider.example',
    };
    const hidden = withoutHost({ ...FULL, ...texts }, hide);
    expect(JSON.stringify(hidden)).not.toContain('provider.example');
    expect(hidden).toMatchObject({ id: '1001', title: 'b source.invalid' });
    expect(withoutHost(BARE, hide)).toStrictEqual(BARE);
  });
});
