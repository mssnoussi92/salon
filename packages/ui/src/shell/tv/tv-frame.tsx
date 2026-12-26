// The TV's frame (UI-13b; docs/briefs/UI-13b.md b1 to b5; 05 §2.12 to §2.14, §3.2, §3.6): the wall with
// the lamp's light and the table under every screen, the top line, and the words and the window that a
// screen gives (`useWall`). The page never scrolls there: the screen is a box that ends where the TV does.
// What never changes is one still layer (`.stage`), the words and the window are small ones of their own,
// so a focus that moves has nothing of the frame drawn again (UI-21). A lazy chunk (entry.ts). In the
// player (`light: 'off'`) there is no frame.
import { useLayoutEffect, useRef } from 'preact/hooks';
import { cx } from '../../components/control.ts';
import { afterPicture } from '../after-picture.ts';
import { useApp } from '../context.ts';
import type { HeaderModel } from '../header/header-model.ts';
import { screenScope, type NavigationController } from '../navigation.ts';
import { ArchWindow } from '../stage/arch-window.tsx';
import { TopLine, type LineLook } from '../stage/top-line.tsx';
import { WallNotice } from '../stage/notice.tsx';
import type { NoticeLine, StageControl } from '../stage/types.ts';
import { useLight } from '../stage/use-light.ts';
import { Wall } from '../stage/wall.tsx';
import { useStore } from '../use-store.ts';
import styles from './frame.module.css';

const WINDOW = { window: styles.arch, pane: styles.archPane, veil: styles.veil };

const LINE: LineLook = {
  line: styles.topLine,
  brand: styles.brand,
  bar: styles.bar,
  sections: styles.sections,
  accounts: styles.accounts,
  accountsIcon: styles.accountsIcon,
  accountsWords: styles.accountsWords,
  onFocus: styles.onFocus,
  named: styles.named,
  mark: styles.mark,
  danger: styles.danger,
  clock: styles.clock,
};

export interface TvFrameProps {
  readonly model: HeaderModel;
  readonly stage: StageControl;
  readonly navigation: NavigationController;
  /** An account that ends, or an update (05 §4.5). */
  readonly notice: NoticeLine | null;
}

export function TvFrame({ model, stage, navigation, notice }: TvFrameProps) {
  const now = useStore(stage.now);
  const says = useStore(stage.parts.wall);
  const { key, status } = useStore(navigation.screen);
  const covered = useStore(useApp().overlays.dialogOpen);
  const deep = useStore(model.section) === null;
  const lit = now.light !== 'off';
  useLight(lit, now);
  // The table slides when its edge moves under a screen that stays, not when another screen comes: one that
  // comes back on a part of its own (Home on its evening) says its edge after the shell has changed screens,
  // so nothing slides before the screen has been seen.
  const seen = useRef<number | null>(null);
  useLayoutEffect(() => {
    seen.current = null;
    if (status === 'loading') return undefined;
    return afterPicture(() => {
      seen.current = key;
    });
  }, [key, status]);
  const last = useRef({ key, top: now.tableTop, slides: false });
  if (last.current.top !== now.tableTop || last.current.key !== key) {
    last.current = { key, top: now.tableTop, slides: seen.current === key };
  }
  const { slides } = last.current;
  if (!lit) return null;
  return (
    <div
      class={cx(
        styles.tvFrame,
        now.tableTop === 134 && styles.plain,
        deep && styles.deep,
        slides && styles.slides,
      )}
      data-top={now.tableTop}
      data-notice={notice === null ? undefined : ''}
      data-window={says === null ? undefined : (says.window?.kind ?? 'none')}
    >
      <div class={styles.stage} aria-hidden="true" data-stage="behind">
        <div class={styles.wall} data-stage="wall" />
        <div class={styles.light} data-stage="light" />
        <div class={styles.table} data-stage="table" />
      </div>
      <ArchWindow stage={stage} says={says} look={WINDOW} />
      {says !== null && (
        <div class={styles.over}>
          <Wall says={says} top={now.tableTop} scope={screenScope(key)} covered={covered} />
        </div>
      )}
      <TopLine model={model} look={LINE} />
      {notice !== null && <WallNotice line={notice} />}
    </div>
  );
}
