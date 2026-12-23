// STUB of CMP-03a's rows file (QA-15): `<name>.rows.json.gz`, one JSON array per title and line, so
// neither writing nor reading it holds the whole text at once. A row keeps every field of
// ItemSummary, which the paged category endpoint gives back (ADR-0011 §7), and the title's search
// words. No credentials: the source drops an image address that holds one.
import { createReadStream, createWriteStream } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGunzip, createGzip } from 'node:zlib';
import { normaliseText, type CatalogueKind, type ItemSummary } from '@salon/core/domain';

export type Row = readonly [
  kind: CatalogueKind,
  id: string,
  name: string,
  /** null: the same as the name. */
  title: string | null,
  /** The title's normalised words (ADR-0019 §7), separated by spaces. */
  words: string,
  /** Separated by commas. */
  categoryIds: string,
  year: number | null,
  rating: number | null,
  addedAt: number | null,
  image: string | null,
  adult: boolean | null,
  container: string | null,
  num: number | null,
  epgChannelId: string | null,
  archiveDays: number | null,
];

export function rowOf(kind: CatalogueKind, item: ItemSummary): Row {
  return [
    kind,
    item.id,
    item.name,
    item.title === item.name ? null : item.title,
    normaliseText(item.title).join(' '),
    item.categoryIds.join(','),
    item.year ?? null,
    item.rating ?? null,
    item.addedAt ?? null,
    item.image ?? null,
    item.adult ?? null,
    item.container ?? null,
    item.num ?? null,
    item.epgChannelId ?? null,
    item.archiveDays ?? null,
  ];
}

const ROWS_PER_WRITE = 500;

function* linesOf(rows: readonly Row[]): Generator<string> {
  for (let start = 0; start < rows.length; start += ROWS_PER_WRITE) {
    const some = rows.slice(start, start + ROWS_PER_WRITE);
    yield some.map((row) => `${JSON.stringify(row)}\n`).join('');
  }
}

export async function writeRows(file: string, rows: readonly Row[]): Promise<void> {
  const out = createWriteStream(file, { mode: 0o600 });
  await pipeline(Readable.from(linesOf(rows)), createGzip(), out);
}

export async function readRows(file: string): Promise<Row[]> {
  const rows: Row[] = [];
  const text = createReadStream(file).pipe(createGunzip()).setEncoding('utf8');
  let rest = '';
  for await (const chunk of text) {
    const lines = (rest + String(chunk)).split('\n');
    rest = lines.pop() ?? '';
    for (const line of lines) rows.push(JSON.parse(line) as Row);
  }
  return rows;
}
