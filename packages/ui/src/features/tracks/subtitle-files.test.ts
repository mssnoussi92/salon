// The part that reads a subtitle file (CHORE-SIZE-17; PLY-07a): asked for when a file is chosen and
// never before, said in a toast when it doesn't load and asked for again by the next file; a player
// left meanwhile, or on another item, is shown and told nothing. The files themselves, read and
// refused, and the player's own steps are ../player/player-subtitle-file.test.tsx's and the core's.
import type { OutsideSubtitlesControl, OutsideTextState, ReadSubtitleFile } from '@salon/core/app';
import type { ItemKey } from '@salon/core/domain';
import { writable } from '@salon/core/ports';
import { describe, expect, it, vi } from 'vitest';
import { createSubtitleFiles, type PickedFile, type SubtitleFileNews } from './subtitle-files.ts';

const bytes = new Uint8Array([1, 2, 3]);
const FILE: PickedFile = {
  name: 'Film.fr.srt',
  size: bytes.byteLength,
  arrayBuffer: () => Promise.resolve(bytes.slice().buffer),
};
const GONE: PickedFile = { ...FILE, arrayBuffer: () => Promise.reject(new Error('gone')) };
const FILM_2 = 'film-2' as ItemKey;
const FILM_3 = 'film-3' as ItemKey;
const SUBTITLES = { source: 'file', label: 'Film.fr', vtt: () => 'WEBVTT' } as const;

function setup() {
  const told: SubtitleFileNews[] = [];
  const read = vi.fn<ReadSubtitleFile>(() => ({ ok: true, subtitles: SUBTITLES }));
  const reader = vi.fn<() => Promise<ReadSubtitleFile>>(() => Promise.resolve(read));
  const addSubtitles = vi.fn<OutsideSubtitlesControl['addSubtitles']>(() => true);
  let away = false;
  let item = FILM_2;
  const files = createSubtitleFiles({
    control: {
      outsideText: writable<OutsideTextState | null>(null),
      addSubtitles,
      shiftSubtitles: () => undefined,
    },
    tell: (news) => told.push(news),
    item: () => item,
    away: () => away,
    reader,
  });
  const leave = (): void => {
    away = true;
  };
  const moveTo = (next: ItemKey): void => {
    item = next;
  };
  return { files, told, read, reader, addSubtitles, leave, moveTo };
}

describe('the reader’s part (CHORE-SIZE-17)', () => {
  it('is asked for by a file, not by the player, and not for one that is too large', async () => {
    const { files, reader, told, addSubtitles } = setup();
    expect(reader).not.toHaveBeenCalled();
    await files.load({ ...FILE, size: 2 * 1024 * 1024 + 1 });
    expect(reader).not.toHaveBeenCalled();
    await files.load(FILE);
    expect(reader).toHaveBeenCalledOnce();
    expect(addSubtitles).toHaveBeenCalledExactlyOnceWith(SUBTITLES);
    expect(told).toEqual([{ kind: 'too-large' }, { kind: 'added', name: 'Film.fr' }]);
  });

  it('not loaded: it says so, and choosing the file again asks for it again', async () => {
    const { files, reader, told, addSubtitles } = setup();
    reader.mockRejectedValueOnce(new Error('offline'));
    await files.load(FILE);
    expect(told).toEqual([{ kind: 'not-loaded' }]);
    expect(addSubtitles).not.toHaveBeenCalled();
    await files.load(FILE);
    expect(reader).toHaveBeenCalledTimes(2);
    expect(told[1]).toEqual({ kind: 'added', name: 'Film.fr' });
  });

  it('a file that can’t be read says only that, whether the part loads or not', async () => {
    const { files, reader, told } = setup();
    reader.mockRejectedValueOnce(new Error('offline'));
    await files.load(GONE);
    await files.load(GONE);
    expect(told).toEqual([{ kind: 'unreadable' }, { kind: 'unreadable' }]);
  });

  /** `FILE` chosen on film 2, its reader still on its way: `arrive` gives it. */
  function chosen(player: ReturnType<typeof setup>) {
    let give: (read: ReadSubtitleFile) => void = () => undefined;
    player.reader.mockReturnValueOnce(
      new Promise((resolve) => {
        give = resolve;
      }),
    );
    const loading = player.files.load(FILE);
    return (): Promise<void> => {
      give(player.read);
      return loading;
    };
  }

  it('the player left while it loads: nothing is shown and nothing said', async () => {
    const player = setup();
    const arrive = chosen(player);
    player.leave();
    await arrive();
    expect(player.addSubtitles).not.toHaveBeenCalled();
    expect(player.told).toEqual([]);
  });

  it('another item on screen by then: the same; back on the file’s own, it is shown', async () => {
    const player = setup();
    const late = chosen(player);
    player.moveTo(FILM_3);
    await late();
    expect(player.addSubtitles).not.toHaveBeenCalled();
    expect(player.told).toEqual([]);
    player.moveTo(FILM_2);
    const back = chosen(player);
    player.moveTo(FILM_3);
    player.moveTo(FILM_2);
    await back();
    expect(player.addSubtitles).toHaveBeenCalledExactlyOnceWith(SUBTITLES);
  });

  it('a file that can’t be read says so on its own item only', async () => {
    const player = setup();
    const loading = player.files.load(GONE);
    player.moveTo(FILM_3);
    await loading;
    expect(player.told).toEqual([]);
  });
});
