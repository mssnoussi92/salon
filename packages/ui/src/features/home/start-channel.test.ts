// "When Salon opens: the last channel" (PERS-05, J14): which starts go to it, and what they hand to the
// player. Stand-ins; placeholders only.
import type { GroupedChannel } from '@salon/core/app';
import { writable } from '@salon/core/ports';
import { describe, expect, it, vi } from 'vitest';
import type { Navigation } from '../../shell/types.ts';
import { BACKUP, MAIN, household, movedTo } from './household.test-support.ts';
import { startChannel, type StartChannelDeps } from './start-channel.ts';
import { ACCOUNT, fakeLibrary, fakePlayer, favourite, lastChannel } from './test-support.tsx';
import type { HomeAccount } from './types.ts';

const openedBy = (type?: string): Pick<Performance, 'getEntriesByType'> => ({
  getEntriesByType: () =>
    type === undefined ? [] : [{ type } as unknown as PerformanceNavigationTiming],
});
const nav = {} as Navigation;

function setUp(over: Partial<StartChannelDeps> = {}) {
  const player = fakePlayer();
  const library = fakeLibrary({ lastChannel: lastChannel('5'), live: [favourite('live', '1')] });
  const deps: StartChannelDeps = {
    page: { hash: '', performance: openedBy('navigate') },
    read: Promise.resolve(),
    library: library.service,
    account: writable<HomeAccount | null>(ACCOUNT),
    player,
    ...over,
  };
  return { player, library, start: () => startChannel(deps) };
}

describe('startChannel (PERS-05)', () => {
  it.each(['', '#', '#/', '#/home'])(
    'a page opened on "%s" starts on the channel, which plays for its account',
    async (hash) => {
      const s = setUp({ page: { hash, performance: openedBy('navigate') } });
      const open = await s.start();
      expect(s.player.play).not.toHaveBeenCalled();
      open?.(nav);
      expect(s.player.play).toHaveBeenCalledTimes(1);
      const [, ctx] = s.player.play.mock.calls[0] ?? [];
      expect(ctx).toMatchObject({ accountId: ACCOUNT.id, item: { kind: 'live', id: '5' } });
      expect(ctx?.zapList).toBeUndefined();
    },
  );

  it('a favourite has the favourites to zap through, as from Home', async () => {
    const s = setUp({
      library: fakeLibrary({
        lastChannel: lastChannel('5'),
        live: [favourite('live', '1'), favourite('live', '5')],
      }).service,
    });
    (await s.start())?.(nav);
    expect(s.player.play.mock.calls[0]?.[1].zapList).toMatchObject({ index: 1 });
  });

  it.each(['reload', 'back_forward', 'prerender', undefined])(
    'a page the browser calls "%s" is Home’s',
    async (type) => {
      const s = setUp({ page: { hash: '', performance: openedBy(type) } });
      expect(await s.start()).toBeNull();
    },
  );

  it('nor does an address that names a screen, or a browser that says nothing', async () => {
    for (const hash of ['#/send?code=ABC', '#/live', '#/play/live/5', '#/welcome']) {
      const s = setUp({ page: { hash, performance: openedBy('navigate') } });
      expect(await s.start()).toBeNull();
    }
    expect(await setUp({ page: { hash: '' } }).start()).toBeNull();
  });

  it('waits for the channel to be read; none, or one not shown here, is Home’s', async () => {
    let done: () => void = () => undefined;
    const s = setUp({ read: new Promise<void>((resolve) => (done = resolve)) });
    s.library.lastChannel.set(null);
    const started = s.start();
    s.library.lastChannel.set(lastChannel('7'));
    done();
    (await started)?.(nav);
    expect(s.player.play.mock.calls[0]?.[1].item.id).toBe('7');

    const none = setUp({ library: fakeLibrary().service });
    expect(await none.start()).toBeNull();
  });

  describe('several accounts', () => {
    const home = (live = [favourite('live', '1')]) =>
      household([
        { account: MAIN, nickname: 'Trial Monday' },
        {
          account: BACKUP,
          nickname: 'Backup',
          live,
          lastChannel: { ...movedTo(favourite('live', '5'), BACKUP), kind: 'live', watchedAt: 1 },
        },
      ]);

    it('together: it plays from the account that has it, with the favourites when it is one', async () => {
      const both = home([favourite('live', '5')]);
      const keep = vi.fn<(entries: readonly unknown[], rows: readonly GroupedChannel[]) => void>();
      const s = setUp({
        together: both.pages.together,
        across: both.across,
        accounts: { zap: { keep } },
      });
      (await s.start())?.(nav);
      const [, ctx] = s.player.play.mock.calls[0] ?? [];
      expect(ctx).toMatchObject({ accountId: BACKUP.id, item: { id: '5' }, zapList: { index: 0 } });
      expect(keep).toHaveBeenCalledTimes(1);
    });

    it('its account has ended: Home', async () => {
      const both = home();
      both.expire(BACKUP);
      const s = setUp({ together: writable(true), across: both.across });
      expect(await s.start()).toBeNull();
    });

    it('one shown alone, or lists that didn’t load: the account in use’s own', async () => {
      const both = home();
      both.view.set('one');
      const load = vi.fn(() => both.across.load());
      const alone = setUp({ together: both.pages.together, across: { load } });
      (await alone.start())?.(nav);
      expect(load).not.toHaveBeenCalled();
      expect(alone.player.play.mock.calls[0]?.[1].accountId).toBe(ACCOUNT.id);

      const failed = setUp({
        together: writable(true),
        across: { load: () => Promise.resolve(null) },
      });
      (await failed.start())?.(nav);
      expect(failed.player.play.mock.calls[0]?.[1].accountId).toBe(ACCOUNT.id);
    });
  });
});
