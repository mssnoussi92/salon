// The part that reads a subtitle file (CHORE-SIZE-17; PLY-07a): asked for when a file is chosen and
// never before, said in a toast when it doesn't load and asked for again by the next file; a player
// left meanwhile shows nothing over the next film. The files themselves, read and refused, are
// ../player/player-subtitle-file.test.tsx's and the core's.
import type { OutsideSubtitlesControl, OutsideTextState, ReadSubtitleFile } from '@salon/core/app';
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
const SUBTITLES = { source: 'file', label: 'Film.fr', vtt: () => 'WEBVTT' } as const;

function setup() {
  const told: SubtitleFileNews[] = [];
  const read = vi.fn<ReadSubtitleFile>(() => ({ ok: true, subtitles: SUBTITLES }));
  const reader = vi.fn<() => Promise<ReadSubtitleFile>>(() => Promise.resolve(read));
  const addSubtitles = vi.fn<OutsideSubtitlesControl['addSubtitles']>(() => true);
  let left = false;
  const files = createSubtitleFiles({
    control: {
      outsideText: writable<OutsideTextState | null>(null),
      addSubtitles,
      shiftSubtitles: () => undefined,
    },
    tell: (news) => told.push(news),
    left: () => left,
    reader,
  });
  const leave = (): void => {
    left = true;
  };
  return { files, told, read, reader, addSubtitles, leave };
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

  it('the player left while it loads: nothing is shown and nothing said', async () => {
    const { files, reader, read, told, addSubtitles, leave } = setup();
    let arrive: (read: ReadSubtitleFile) => void = () => undefined;
    reader.mockReturnValueOnce(
      new Promise((resolve) => {
        arrive = resolve;
      }),
    );
    const loading = files.load(FILE);
    leave();
    arrive(read);
    await loading;
    expect(addSubtitles).not.toHaveBeenCalled();
    expect(told).toEqual([]);
  });
});
