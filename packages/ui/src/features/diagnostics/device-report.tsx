// The device report in Diagnostics (US-52b; DIAG-05; US-52 AC5; 05 §4.13): what this browser says it
// plays, one line per format, and the key test. The owner sends either as one picture (no agent
// touches a real device, OD-08), so each names the device beside its answers.
//
// The key test is the only thing that records keys (US-52 AC5, 2026-12-24: a session's keys can hold
// a password typed on the remote). It opens on purpose, shows each key and lets none act: arrows and
// OK do nothing else. Back ends it, as it closes any dialog (the shell's, 03 §3.6), so no key of the
// test can keep it open; it also ends after 30 s without a key, for a remote whose Back Salon
// doesn't know. The mouse has Close, a finger the sheet's ✕.
import type { InputEvent } from '@salon/core/ports';
import type { ActionResult } from '@salon/focus';
import type { ComponentChildren } from 'preact';
import { useEffect } from 'preact/hooks';
import { Button } from '../../components/button.tsx';
import { cx, useControl } from '../../components/control.ts';
import { EmptyState } from '../../components/feedback.tsx';
import { Sheet } from '../../components/overlays.tsx';
import { Skeleton } from '../../components/spinner.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useApp, useUiMode } from '../../shell/context.ts';
import { FocusZone, useFocusEngine, useFocusItem } from '../../shell/focus/index.ts';
import { useStore } from '../../shell/use-store.ts';
import { FOCUS_RING_CLASSES, UTILITY_CLASSES } from '../../styles/index.ts';
import type { DiagnosticsModel } from './diagnostics-model.ts';
import styles from './diagnostics.module.css';
import { browserName } from './facts.ts';
import type { Fact } from './types.ts';
import { formatFacts, joined, keyFact } from './words.ts';

/** A label and its value, or a text bar while it loads. */
export function FactLine({ fact }: { readonly fact: Fact }) {
  const ltr = fact.ltr === true;
  return (
    <div class={styles.fact}>
      <dt class={styles.factLabel}>{fact.label}</dt>
      <dd class={cx(styles.factValue, fact.id === 'browser' && styles.factSmall)}>
        {fact.value === null ? (
          <span class={styles.factSkeleton}>
            <Skeleton shape="text" />
          </span>
        ) : (
          <span class={ltr ? UTILITY_CLASSES.tabularNums : undefined} dir={ltr ? 'ltr' : undefined}>
            {fact.value}
          </span>
        )}
      </dd>
    </div>
  );
}

/** The section's focus zone, its list on TV, and the key test: the page shows the whole section. */
export const FORMATS_ZONE = 'formats';
export const FORMATS_LIST = 'formats.list';
export const KEY_TEST_BUTTON = 'keytest';

/**
 * **Test the keys**: on the title's line on TV (CHORE-SCREEN-20), under the formats elsewhere.
 * `order`: its place on the title's line.
 */
export function KeyTestButton(props: {
  readonly model: DiagnosticsModel;
  readonly order?: number;
}) {
  const { t } = useTranslator();
  const { overlays } = useApp();
  const { model, order } = props;
  const openTest = (): void => {
    overlays.openDialog({
      labelledBy: KEY_TEST_TITLE_ID,
      render: (close) => <KeyTest model={model} close={close} />,
      onClose: (reason) => model.stopKeyTest(reason === 'back'),
    });
  };
  return (
    <Button
      id={KEY_TEST_BUTTON}
      label={t('diagnostics.test')}
      haspopup="dialog"
      onPress={openTest}
      {...(order === undefined ? {} : { focus: { order } })}
    />
  );
}

/**
 * TV: the formats take the focus as one block, as a licence's card does, so that Down shows them
 * whole on its way to the logs; OK does nothing there.
 */
function FormatsStop({ children }: { readonly children: ComponentChildren }) {
  const ref = useFocusItem(FORMATS_LIST);
  return (
    <div ref={ref} tabIndex={-1} class={cx(styles.stop, FOCUS_RING_CLASSES.ring)}>
      {children}
    </div>
  );
}

/** What the browser says it plays, with the button that opens the key test under it (not on TV). */
export function DeviceFormats({ model }: { readonly model: DiagnosticsModel }) {
  const words = useTranslator();
  const tv = useUiMode() === 'tv';
  const report = useStore(model.device);
  const titleId = useFocusEngine().scoped('formats-title');
  const list = (
    <dl class={cx(styles.facts, styles.columns)}>
      {formatFacts(report === null ? null : report.formats, words).map((fact) => (
        <FactLine key={fact.id} fact={fact} />
      ))}
    </dl>
  );
  return (
    <section class={styles.section} aria-labelledby={titleId}>
      <FocusZone id={FORMATS_ZONE} layout="column" order={1}>
        <h2 id={titleId} class={styles.heading}>
          {words.t('diagnostics.formats')}
        </h2>
        {tv ? <FormatsStop>{list}</FormatsStop> : list}
        {!tv && (
          <div class={styles.reportSlot}>
            <KeyTestButton model={model} />
          </div>
        )}
      </FocusZone>
    </section>
  );
}

const KEY_TEST_TITLE_ID = 'diagnostics-keytest-title';

/** The last keys it shows: what one screen holds, so that one picture has them all. */
const KEYS_SHOWN = { tv: 28, desktop: 20, touch: 8 } as const;

/** Every key but Back does nothing here but show: consumed, so its default is prevented too. */
const swallow = (event: InputEvent): ActionResult => event.action !== 'back';

/** The keys as they come, newest first, in a box that holds the focus while the test runs. */
function KeysReceived({ model }: { readonly model: DiagnosticsModel }) {
  const words = useTranslator();
  const mode = useUiMode();
  const { keys } = useStore(model.view);
  const box = useControl('keytest.keys', undefined, { onAction: swallow });
  return (
    <div
      ref={box}
      class={cx(styles.reportBox, FOCUS_RING_CLASSES.ring)}
      tabIndex={-1}
      aria-live="polite"
    >
      {keys.length === 0 ? (
        <div class={styles.keys}>
          <EmptyState text={words.t('diagnostics.test.empty')} />
        </div>
      ) : (
        <dl class={cx(styles.keys, styles.columns)}>
          {keys.slice(0, KEYS_SHOWN[mode]).map((row) => (
            <FactLine key={row.key} fact={keyFact(row, words)} />
          ))}
        </dl>
      )}
    </div>
  );
}

function KeyTest(props: { readonly model: DiagnosticsModel; readonly close: () => void }) {
  const { model, close } = props;
  const { t } = useTranslator();
  const mode = useUiMode();
  const { profile, device } = model.factsInput();
  // Once it shows, so the OK that opened it isn't one of its keys.
  useEffect(() => model.startKeyTest(close), [model, close]);
  const title = t('diagnostics.test.title');
  const body = (
    <>
      <p class={styles.reportSentence}>{t('diagnostics.test.sentence')}</p>
      <p class={styles.reportSentence} dir="ltr">
        {joined([profile, browserName(device)])}
      </p>
      <KeysReceived model={model} />
    </>
  );
  if (mode === 'touch') {
    return (
      <Sheet
        id="keytest"
        titleId={KEY_TEST_TITLE_ID}
        title={title}
        onClose={close}
        defaultChild="keytest.keys"
      >
        {body}
      </Sheet>
    );
  }
  return (
    <FocusZone
      id="keytest"
      type="trap"
      layout="column"
      defaultChild="keytest.keys"
      class={styles.panel}
      onAction={swallow}
    >
      <h2 id={KEY_TEST_TITLE_ID} class={styles.panelTitle}>
        {title}
      </h2>
      {body}
      {/* For the mouse: every key is the test's, and a TV leaves with Back. */}
      {mode === 'desktop' && (
        <div class={styles.reportActions}>
          <Button id="keytest.close" label={t('diagnostics.report.close')} onPress={close} />
        </div>
      )}
    </FocusZone>
  );
}
