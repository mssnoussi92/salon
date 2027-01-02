// Welcome (S01; US-01, 05 §4.1): the content-free first screen while no account is saved, the same on
// every device (UI-19a): the hour's greeting, what to do, that Salon has nothing of its own, and at most
// three keys. The form is its own page.
// - TV: **Receive from my phone** first, with the companion (US-05a); **Type it here**; **About**.
//   Elsewhere, and without the companion: **Add an account**, **Try again** where a home server is
//   expected and silent (the mark's lamp is out), **About**.
// - In the Android app a phone and a tablet receive too (AND-03e): **Receive from another device** is on the
//   page, under the words, so that Add an account keeps its place in the slot when the answer comes late.
// - The keys are on the table (TV, laptop) or in the slot, About as a line of text under them (phone).
// - A companion that answers after the screen is drawn adds its key and leaves the focus where it is,
//   unless no key was pressed yet, or Try again asked for it: then Receive takes it.
// - Why it opened when Salon had an account (WSK-02) takes the place of the line that says what to do.
import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { Button } from '../../components/button.tsx';
import { cx } from '../../components/control.ts';
import { minuteOf } from '../../components/ends-at.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useApp, useUiMode } from '../../shell/context.ts';
import { FocusZone, useFocusEngine } from '../../shell/focus/index.ts';
import { defineScreen } from '../../shell/screen.ts';
import { useStage, useTableSlot, useTitleLine, useWall } from '../../shell/stage/use-stage.ts';
import { useMediaQuery, useTouchLayout } from '../../shell/touch-layout.ts';
import { Window } from '../../shell/touch/window.tsx';
import type { ScreenModule, ScreenProps } from '../../shell/types.ts';
import { useStore } from '../../shell/use-store.ts';
import { placeWords, receives, useIsPhone } from '../handoff/here.ts';
import { greetingOf } from '../home/evening.ts';
import type { OnboardingDeps, WelcomeProblem } from './types.ts';
import { createWelcomeModel, type WelcomeModel } from './welcome-model.ts';
import styles from './welcome.module.css';

/** Why the welcome opened at start (WSK-02), in words. */
const PROBLEM_WORDS = {
  'storage-lost': 'onboarding.welcome.lost',
  'not-opened': 'onboarding.welcome.notopened',
} as const satisfies Record<WelcomeProblem, string>;

/** The Fold opened: the window on its first page, the words on the second (05 §3.5). */
const PAGES_QUERY = '(min-width: 744px) and (min-height: 500px)';

function useReceiving(model: WelcomeModel): boolean {
  const offered = useStore(model.receiving);
  return receives(useUiMode()) && offered;
}

/** What the screen says, on the wall or on its own page. */
function useWords(model: WelcomeModel) {
  const { t } = useTranslator();
  const now = useStore(minuteOf(useApp().clock));
  const problem = useStore(model.problem);
  const receiving = useReceiving(model);
  const silent = useStore(model.silent);
  const touch = useUiMode() === 'touch';
  const phone = useIsPhone(useUiMode());
  const offer = receiving
    ? 'onboarding.welcome.phone'
    : silent
      ? 'onboarding.welcome.silent'
      : 'onboarding.welcome.start';
  // In the Android app Receive shows with a silent server too: it leads to the server's address.
  const next = import.meta.env.SALON_ANDROID && silent ? 'onboarding.welcome.silent' : offer;
  const here = import.meta.env.SALON_ANDROID && touch && next === 'onboarding.welcome.phone';
  return {
    greeting: t(`home.greeting.${greetingOf(now)}`),
    sentence:
      here && problem === null
        ? t('handoff.here.welcome', phone)
        : t(problem === null ? next : PROBLEM_WORDS[problem]),
    note: t('onboarding.welcome.note'),
    window: { kind: 'mark', lit: !silent } as const,
  };
}

/** **Try again**: asks the home server once more, and waits for its answer. */
function useAgain(model: WelcomeModel) {
  const [asking, setAsking] = useState(false);
  /** The answer that comes next is Try again's own. */
  const asked = useRef(false);
  const again = (): void => {
    asked.current = true;
    setAsking(true);
    void model.again().then(() => {
      asked.current = false;
      setAsking(false);
    });
  };
  return { asking, asked, again };
}

function Rights() {
  const { t } = useTranslator();
  return <p class={styles.rights}>{t('onboarding.welcome.rights')}</p>;
}

/** TV and laptop: the wall says it, the keys are on the table (05 §4.1). */
function OnTable({ model }: { readonly model: WelcomeModel }) {
  const { t } = useTranslator();
  const { engine, scoped } = useFocusEngine();
  const { greeting, sentence, note, window } = useWords(model);
  const receiving = useReceiving(model);
  const silent = useStore(model.silent);
  const { asking, asked, again } = useAgain(model);
  const pressed = useRef(false);
  useStage({ tableTop: 768 });
  useWall({ size: 1, title: greeting, sentence, facts: note, window });
  // The interface mode was changed on this screen (US-15 AC4): the key that had the focus is gone.
  useLayoutEffect(() => {
    if (engine.focused.get() === null) engine.focus(scoped('actions'));
  }, [engine, scoped]);
  const before = useRef({ receiving, silent });
  useLayoutEffect(() => {
    const was = before.current;
    before.current = { receiving, silent };
    // Try again was answered and goes: the focus is on the first key, never lost.
    const answered = was.silent && !silent && asked.current;
    if (answered || (receiving && !was.receiving && !pressed.current)) {
      engine.focus(scoped(receiving ? 'receive' : 'add'));
    }
  }, [receiving, silent, engine, scoped]);
  return (
    <section class={styles.table}>
      <FocusZone
        id="actions"
        layout="row"
        defaultChild={receiving ? 'receive' : 'add'}
        onAction={() => {
          pressed.current = true;
        }}
        class={styles.keys}
      >
        {receiving && (
          <Button
            id="receive"
            variant="primary"
            icon="phone"
            label={t('handoff.receive.open')}
            focus={{ order: 0 }}
            onPress={() => model.receive()}
          />
        )}
        <Button
          id="add"
          variant={receiving ? 'secondary' : 'primary'}
          icon="edit"
          label={t(receiving ? 'onboarding.welcome.type' : 'onboarding.welcome.add')}
          focus={{ order: 1 }}
          onPress={() => model.addAccount()}
        />
        {silent && (
          <Button
            id="again"
            icon="refresh"
            label={t('onboarding.welcome.again')}
            loading={asking}
            focus={{ order: 2 }}
            onPress={again}
          />
        )}
        <Button
          id="about"
          icon="info"
          label={t('onboarding.welcome.about')}
          focus={{ order: 3 }}
          onPress={() => model.about()}
        />
      </FocusZone>
      <Rights />
    </section>
  );
}

/** Phone and Fold: the window, the words, the keys in the slot under the thumb. */
function OnPage({ model }: { readonly model: WelcomeModel }) {
  const translator = useTranslator();
  const { t } = translator;
  const receiving = useReceiving(model);
  const { greeting, sentence, note, window } = useWords(model);
  const silent = useStore(model.silent);
  const { asking, again } = useAgain(model);
  const upright = useTouchLayout(useUiMode()) !== 'landscape';
  const pages = useMediaQuery(PAGES_QUERY, false);
  useTitleLine({ title: t('shell.app.name'), onBack: null });
  const about: ComponentChildren = (
    <Button
      id="about"
      variant="ghost"
      label={t('onboarding.welcome.about')}
      class={styles.about}
      onPress={() => model.about()}
    />
  );
  const retry = silent && (
    <Button
      id="again"
      icon="refresh"
      label={t('onboarding.welcome.again')}
      loading={asking}
      focus={{ order: 1 }}
      onPress={again}
    />
  );
  // Only a phone held upright has a line under its keys, and a place beside the main one is not
  // drawn when it is held sideways: there they are on the page.
  const under = upright && !pages;
  useTableSlot({
    main: {
      id: 'add',
      label: t('onboarding.welcome.add'),
      onPress: () => model.addAccount(),
    },
    ...(upright && retry !== false ? { others: retry } : {}),
    ...(under ? { under: about } : {}),
  });
  return (
    <section class={cx(styles.page, pages && styles.pages)}>
      {upright && (
        <div class={styles.window}>
          <Window picture={window} size="home" />
        </div>
      )}
      <div class={styles.words}>
        <h1 class={styles.greeting}>{greeting}</h1>
        <p class={styles.sentence}>{sentence}</p>
        <p class={styles.note}>{note}</p>
        <Rights />
        {import.meta.env.SALON_ANDROID && receiving && (
          <FocusZone id="receiving" layout="row" class={styles.receive}>
            <Button
              id="receive"
              icon="phone"
              label={placeWords('touch', translator)('open')}
              onPress={() => model.receive()}
            />
          </FocusZone>
        )}
        {!under && (
          <FocusZone id="actions" layout="row" class={styles.pageKeys}>
            {!upright && retry}
            {about}
          </FocusZone>
        )}
      </div>
    </section>
  );
}

function WelcomeView({ model }: ScreenProps<WelcomeModel>) {
  return useUiMode() === 'touch' ? <OnPage model={model} /> : <OnTable model={model} />;
}

/** The welcome of one feature instance. */
export function welcomeScreen(deps: OnboardingDeps): ScreenModule {
  return defineScreen({
    createModel: (ctx) => createWelcomeModel(ctx, deps),
    View: WelcomeView,
  });
}
