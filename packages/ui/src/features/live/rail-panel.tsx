// The panel in the rail's place that Live TV, Movies and Series have alike (US-72 PR 3c, PR 8): the way to
// the other list, Salon's or the providers', and a rail that stays silent. Each says what failed, and that
// nothing is shown, in its own words (./rules.tsx, ../browse/rules.tsx).
import { writable, type ReadableStore } from '@salon/core/ports';
import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { Button } from '../../components/button.tsx';
import { EmptyState } from '../../components/feedback.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import { FocusZone, useFocusEngine } from '../../shell/focus/index.ts';
import { useStore } from '../../shell/use-store.ts';
import type { LiveEntry, OtherList, RailState } from './live-view.ts';
import styles from './rules.module.css';
import { RAIL_PANEL } from './switched.ts';

const NOT_LATE: ReadableStore<boolean> = writable(false);

interface ModelProps {
  readonly model: {
    readonly rail: ReadableStore<RailState<LiveEntry>>;
    readonly other?: OtherList;
  };
}

const AGAIN = 'again';

/** The panel's words, and with two lists the way to the other one. */
export function OtherWay({ model, children }: ModelProps & { children: ComponentChildren }) {
  const { t } = useTranslator();
  const { other } = model;
  const { engine, scoped } = useFocusEngine();
  const state = useStore(model.rail).s;
  const was = useRef({ state, isOnRetry: false });
  // While it renders, as the button is about to go: silence became a failure under the focus.
  if (was.current.state !== state) {
    was.current = { state, isOnRetry: engine.focused.get()?.id === scoped(AGAIN) };
  }
  useLayoutEffect(() => {
    if (state === 'failed' && was.current.isOnRetry) engine.focus(scoped('panel'));
  }, [engine, scoped, state]);
  if (other === undefined) return <>{children}</>;
  return (
    <FocusZone id={RAIL_PANEL} layout="column" class={styles.stuck}>
      {children}
      <Button
        id="other-list"
        variant="secondary"
        label={other.name(t, false)}
        onPress={() => other.open()}
      />
    </FocusZone>
  );
}

/** Nobody has answered for a while (`OtherList.late`). */
export function SilentRail({ model }: ModelProps) {
  const { t } = useTranslator();
  return (
    <div class={styles.panelArea}>
      <EmptyState
        text={t('live.late')}
        action={{
          id: AGAIN,
          label: t('live.late.again'),
          icon: 'refresh',
          onPress: () => model.other?.again(),
        }}
      />
    </div>
  );
}

/** Whether the rail can't be shown: it failed, it is silent, or no category is left to show. */
export function useRailGone({ rail, other }: ModelProps['model']): boolean {
  const state = useStore(rail);
  const isLate = useStore(other?.late ?? NOT_LATE);
  return isLate || state.s === 'failed' || (state.s === 'ready' && state.shown.length === 0);
}
