// The table under the player's words and keys (UI-18; 05 §2.13, §4.11.4): one for a channel, a film and an
// episode. Its keys stand at its foot, in the same places whether something plays or not: when nothing
// does, what happened to the sources takes the words' place, and what to do comes over the keys, or before
// them where they lie on one line (05 §4.14).
import type { InputEvent } from '@salon/core/ports';
import type { ActionResult } from '@salon/focus';
import type { ComponentChildren, RefObject } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { cx } from '../../components/control.ts';
import { FocusZone, useFocusEngine } from '../../shell/focus/index.ts';
import { useStore } from '../../shell/use-store.ts';
import { ScrollHint } from './controls.tsx';
import { HaltBlock, HaltKeys, type Halt } from './halt.tsx';
import { panelUp, type PlayerModel, type PlayerView } from './player-model.ts';
import playerStyles from './player.module.css';
import { useSheets } from './sheets.ts';
import { isTall, isWide, type TableLayout } from './table-layout.ts';
import styles from './table.module.css';

export interface TableFrameProps {
  /** The focus zone of the player's keys. */
  readonly id: string;
  readonly model: PlayerModel;
  readonly view: PlayerView;
  readonly layout: TableLayout;
  readonly on: boolean;
  readonly halt: Halt | null;
  /** Around the first keys while nothing plays: the screen puts the focus in them. */
  readonly box: RefObject<HTMLDivElement>;
  readonly words: ComponentChildren;
  readonly keys: ComponentChildren;
  /** A pointer is there: Back is a key too (05 §5.6). */
  readonly pointer: boolean;
  readonly keysClass?: string | undefined;
  /** The key that Down from the picture enters. */
  readonly entry?: string;
  /** The Fold's second page. */
  readonly children?: ComponentChildren;
  readonly after?: ComponentChildren;
}

/**
 * On the TV the keys stand on one line, whatever the language, the track and the failure make of their words:
 * when they are too long for it, the player's keys keep their icons (05 §4.14).
 */
function useOneLine(model: PlayerModel, on: boolean): RefObject<HTMLDivElement> {
  const line = useRef<HTMLDivElement>(null);
  // The keys' words follow it by themselves; all else that changes them draws the table again.
  useStore(model.tracks);
  useLayoutEffect(() => {
    const row = line.current?.lastElementChild;
    if (!on || !row) return undefined;
    let gone = false;
    const fit = (): void => {
      if (gone) return;
      row.removeAttribute('data-tight');
      // Not `scrollWidth`: it counts the ring that waits around the last key.
      const last = [...row.querySelectorAll('button')].pop();
      if (!last) return;
      const end = last.getBoundingClientRect().right;
      if (end > row.getBoundingClientRect().right + 1) row.setAttribute('data-tight', '');
    };
    fit();
    if (document.fonts?.status === 'loading') void document.fonts.ready.then(fit);
    return () => {
      gone = true;
      row.removeAttribute('data-tight');
    };
  });
  return line;
}

export function TableFrame(props: TableFrameProps) {
  const { id, model, layout, halt, entry } = props;
  const { engine, scoped } = useFocusEngine();
  const sheets = useSheets();
  const wide = isWide(layout);
  const tall = isTall(layout);
  const tv = layout === 'tv';
  const line = useOneLine(model, tv && props.on && (halt !== null || !model.live));
  /** With the remote and on the laptop a channel still zaps with Up and Down, whichever key is lit (05 §4.14). */
  const zaps = (event: InputEvent): ActionResult => {
    if (halt === null) return undefined;
    const { action, phase } = event;
    if (!wide || !model.canZap) {
      // Nothing is under one line of keys, or a film's end: not the picture, which has gone. Over them the
      // TV has only words.
      const nowhere = action === 'down' ? !tall || halt.alone === true : action === 'up' && tv;
      return nowhere ? true : undefined;
    }
    if (action !== 'up' && action !== 'down') return undefined;
    // Offers stand over the laptop's keys: Up goes to them.
    if (!tv && action === 'up' && halt.run?.s === 'offers') return undefined;
    if (phase !== 'up') model.zap(action === 'up' ? 1 : -1, 'key');
    return true;
  };
  return (
    <div
      class={cx(
        playerStyles.slot,
        styles.table,
        styles[layout],
        !wide && (tall ? styles.tall : styles.low),
        !model.live && styles.film,
      )}
      data-on={props.on ? '' : undefined}
      data-halt={halt === null ? undefined : ''}
      data-alone={halt?.alone === true ? '' : undefined}
      // No accounts to tell of: what to do is all there is.
      data-bare={halt !== null && halt.run === null ? '' : undefined}
      // It covers the foot of the picture: the subtitles rise above it (player-screen.tsx).
      data-covers={wide || layout === 'side' ? '' : undefined}
    >
      <div ref={line} class={styles.page}>
        {halt === null ? (
          props.words
        ) : (
          <div class={styles.halt}>
            <HaltBlock halt={halt} model={model} lying={!tall} layout={layout} />
            <ScrollHint />
          </div>
        )}
        <FocusZone
          id="foot"
          layout={tall ? 'column' : 'row'}
          class={styles.foot}
          order={3}
          onAction={zaps}
        >
          {halt !== null && (
            <HaltKeys
              halt={halt}
              model={model}
              lying={!tall}
              pointer={props.pointer}
              box={props.box}
            />
          )}
          {halt?.alone !== true && (
            <FocusZone
              id={id}
              layout="row"
              class={cx(styles.keys, props.keysClass)}
              order={2}
              {...(entry === undefined ? {} : { defaultChild: entry })}
              onAction={(event) =>
                // Under it is the picture, where Up and Down would zap instead of coming back (US-51c).
                event.action === 'down' && !wide && panelUp(model.view.get()) ? true : undefined
              }
              onBack={() => {
                if (!sheets.cancel()) {
                  const panel = panelUp(model.view.get());
                  // The remote's Back leaves from any key (05 §4.14).
                  if (panel && !tv) engine.focus(scoped('panel'));
                  else if (model.live && !panel) engine.focus(scoped('picture'));
                  else return false;
                }
                return true;
              }}
            >
              {props.keys}
            </FocusZone>
          )}
        </FocusZone>
      </div>
      {props.children}
      {props.after}
    </div>
  );
}
