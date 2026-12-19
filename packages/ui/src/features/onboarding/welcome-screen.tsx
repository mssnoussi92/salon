// Welcome (S01; US-01, 05 §4.1): the content-free first screen while no account is saved. It says
// what Salon is (a player with nothing of its own; you add your own account), offers two actions
// only, Add an account and About (US-01 AC1), and ends with the short disclaimer (PRD §7 L6). No
// image but the wordmark. Two layout families (05 §3.1, UX-1):
// - TV: the name, the two lines and **Add an account** in the middle, focused (05 §5.4), About at
//   the top end (Up from the first action), the disclaimer at the foot; Add an account opens the
//   form on its own screen, where the remote types with the system keyboard (05 §4.2).
// - Phone and desktop: "the welcome and the form are one screen" (05 §4.1), as 05 §4.2's phone
//   wireframe draws it: the name and About on the first line, the account form, then the
//   disclaimer. The form is the root's slot (`AccountForm`): US-02's account form. Its check card
//   (US-04) takes the whole column, as 05 §4.2's "Phone · Check card" draws it: the name, About
//   and the disclaimer give it their place until it returns to the form.
// v0.2 puts **Receive from phone** first among the TV's actions when the companion answers (US-05
// AC7); without CORE-12 nothing here knows of a companion, so every companion action stays hidden.
import { writable } from '@salon/core/ports';
import type { ComponentType } from 'preact';
import { Button } from '../../components/button.tsx';
import { Notice } from '../../components/feedback.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useUiMode } from '../../shell/context.ts';
import { FocusZone } from '../../shell/focus/index.ts';
import { defineScreen } from '../../shell/screen.ts';
import type { ScreenModule, ScreenProps } from '../../shell/types.ts';
import { useStore } from '../../shell/use-store.ts';
import type { FormSlotModel, OnboardingDeps, WelcomeProblem } from './types.ts';
import { createWelcomeModel, type WelcomeModel } from './welcome-model.ts';
import styles from './welcome.module.css';

/** Why the welcome opened at start (WSK-02), in words. */
const PROBLEM_WORDS = {
  'storage-lost': 'onboarding.welcome.lost',
  'not-opened': 'onboarding.welcome.notopened',
} as const satisfies Record<WelcomeProblem, string>;

type FormView = ComponentType<ScreenProps<FormSlotModel>>;

/** A form that never shows a card. */
const NO_CARD = writable(false);

/** About, a quiet button at the top end of the first line (05 §4.1 wireframes). */
function AboutButton(props: { readonly model: WelcomeModel; readonly class?: string | undefined }) {
  const { t } = useTranslator();
  return (
    <Button
      id="about"
      variant="ghost"
      icon="info"
      label={t('onboarding.welcome.about')}
      class={props.class}
      onPress={() => props.model.about()}
    />
  );
}

/** The short disclaimer (PRD §7 L6); About carries the full text. */
function Rights() {
  const { t } = useTranslator();
  return <p class={styles.rights}>{t('onboarding.welcome.rights')}</p>;
}

/** TV: the centred welcome, Add an account focused (05 §4.1 TV wireframe, §5.4). */
function TvWelcome({ model }: { readonly model: WelcomeModel }) {
  const { t } = useTranslator();
  const problem = useStore(model.problem);
  return (
    <FocusZone id="page" layout="column" defaultChild="actions" class={styles.tv}>
      <FocusZone id="top" layout="row" order={0} class={styles.top}>
        <AboutButton model={model} />
      </FocusZone>
      <div class={styles.hero}>
        <h1 class={styles.name}>{t('shell.app.name')}</h1>
        <p class={styles.lead}>{t('onboarding.welcome.lead')}</p>
        <p class={styles.note}>{t('onboarding.welcome.note')}</p>
        {problem !== null && (
          <div class={styles.problem}>
            <Notice text={t(PROBLEM_WORDS[problem])} />
          </div>
        )}
        {/* v0.2: Receive from phone (easiest) above, first and focused (05 §4.1, US-05 AC7). */}
        <FocusZone id="actions" layout="column" order={1} class={styles.actions}>
          <Button
            id="add"
            variant="primary"
            label={t('onboarding.welcome.add')}
            class={styles.add}
            onPress={() => model.addAccount()}
          />
        </FocusZone>
      </div>
      <Rights />
    </FocusZone>
  );
}

/**
 * Phone and desktop: the welcome and the form in one column (05 §4.1). The keyboard starts in the
 * form on the desktop; on the phone and tablet the focus starts on About, so no field takes it at
 * start and the on-screen keyboard stays closed until a field is tapped.
 */
function WelcomeWithForm({
  model,
  Form,
  touch,
}: {
  readonly model: WelcomeModel;
  readonly Form: FormView;
  readonly touch: boolean;
}) {
  const { t } = useTranslator();
  const card = useStore(model.form.card ?? NO_CARD);
  return (
    <div class={styles.page}>
      <FocusZone
        id="page"
        layout="column"
        defaultChild={touch && !card ? 'top' : 'account'}
        class={styles.column}
      >
        {!card && (
          <FocusZone id="top" layout="row" order={0} class={styles.bar}>
            <p class={styles.wordmark}>{t('shell.app.name')}</p>
            <AboutButton model={model} class={styles.about} />
          </FocusZone>
        )}
        <FocusZone id="account" layout="column" order={1}>
          <Form model={model.form} />
        </FocusZone>
        {!card && <Rights />}
      </FocusZone>
    </div>
  );
}

/** The welcome of one feature instance, with the account form the root hands in. */
export function welcomeScreen(
  deps: OnboardingDeps,
  form: ScreenModule<FormSlotModel>,
): ScreenModule {
  const Form: FormView = form.View;
  function WelcomeView({ model }: ScreenProps<WelcomeModel>) {
    const mode = useUiMode();
    return mode === 'tv' ? (
      <TvWelcome model={model} />
    ) : (
      <WelcomeWithForm model={model} Form={Form} touch={mode === 'touch'} />
    );
  }
  return defineScreen({
    createModel: (ctx, params) => createWelcomeModel(ctx, params, deps, form),
    View: WelcomeView,
  });
}
