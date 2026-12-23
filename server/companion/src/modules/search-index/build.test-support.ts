// What the tests of a build share (CMP-03a): a panel with the lists a test gives it, and the search
// for the login and the host in all that a build leaves behind. Invented names only.
import { readFileSync } from 'node:fs';
import type { ServerResponse } from 'node:http';
import { gunzipSync } from 'node:zlib';
import { startPanel, type Panel } from './outbound.test-support.ts';

/** The three lists of categories, then the three of titles: what a build asks for, in its order. */
export const ACTIONS = [
  'get_live_categories',
  'get_vod_categories',
  'get_series_categories',
  'get_live_streams',
  'get_vod_streams',
  'get_series',
] as const;
export type Action = (typeof ACTIONS)[number];
/** A list, or what the panel does instead. */
export type Lists = Partial<Record<Action, readonly unknown[] | ((res: ServerResponse) => void)>>;

/** A panel with these lists; `[]` for the others. */
export function startLists(lists: Lists): Promise<Panel> {
  return startPanel((req, res) => {
    const list = lists[actionOf(req.url ?? '')] ?? [];
    if (typeof list === 'function') list(res);
    else res.end(JSON.stringify(list));
  });
}

const actionOf = (url: string): Action =>
  new URL(url, 'http://panel.example').searchParams.get('action') as Action;

/** What a panel was asked for, in order. */
export const actionsOf = ({ asked }: Panel): Action[] =>
  asked.map((line) => actionOf(line.split(' ')[1] ?? ''));

/** Only its name and its poster interest most tests. */
export const film = (id: number, name: string, more: object = {}): object => ({
  stream_id: id,
  name,
  category_id: '1',
  container_extension: 'mkv',
  ...more,
});
export const FILMS: Lists = {
  get_vod_categories: [{ category_id: '1', category_name: 'FR | Phares' }],
  get_vod_streams: [film(1, 'Le Phare Gris'), film(2, 'Paper Bridge')],
};

/** A text as it is, and percent-encoded up to three times, in both writings of the digits. */
export function encodingsOf(text: string): string[] {
  const forms = [text];
  let form = text;
  for (let times = 1; times <= 3; times += 1) {
    form = encodeURIComponent(form);
    forms.push(
      form,
      form.replace(/%[0-9A-F]{2}/g, (digits) => digits.toLowerCase()),
    );
  }
  return forms;
}

/** Which of these words a text holds, in any case and any of their encodings. */
export const foundIn = (text: string, words: readonly string[]): string[] =>
  words.filter((word) =>
    [...encodingsOf(word), JSON.stringify(word).slice(1, -1), word.replaceAll(' ', '+')].some(
      (form) => text.toLowerCase().includes(form.toLowerCase()),
    ),
  );

/** An index file as text: its first line, then all its members, unzipped. */
export function textOfFile(path: string): string {
  const bytes = readFileSync(path);
  const end = bytes.indexOf('\n');
  return `${bytes.toString('utf8', 0, end)}\n${gunzipSync(bytes.subarray(end + 1)).toString('utf8')}`;
}
