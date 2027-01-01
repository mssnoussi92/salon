// The home server's page (AND-03; 05 §4.12.5), on the account form's looks: what the server gives, one
// field, one key.
// - On the TV, as in that form: OK on the field opens the keyboard, and its Enter asks the server at once.
//   The field is high on the page, above the keyboard, so nothing has to move. With the field emptied,
//   Enter only goes to the key: somebody may empty it to type another address, and that key, read and
//   pressed, is the one way to lose the one in use.
// - An address that looks wrong takes the focus back to the field, with the reason under it. Without a
//   network, or when the device kept nothing, the focus stays on the key, to try again.
import { useEffect, useRef } from 'preact/hooks';
import { Button } from '../../components/button.tsx';
import { cx } from '../../components/control.ts';
import { Notice } from '../../components/feedback.tsx';
import { TextField } from '../../components/field.tsx';
import type { MessageKey } from '../../i18n/types.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useUiMode } from '../../shell/context.ts';
import { FocusZone, useFocusEngine } from '../../shell/focus/index.ts';
import { TABLE_SCOPE } from '../../shell/header/header-model.ts';
import { pageReveal } from '../../shell/page-reveal.ts';
import { defineScreen } from '../../shell/screen.ts';
import { useTableSlot } from '../../shell/stage/use-stage.ts';
import type { ScreenModule, ScreenProps } from '../../shell/types.ts';
import { useStore } from '../../shell/use-store.ts';
import styles from '../onboarding/account-form.module.css';
import { PageTop } from '../tracks/page-top.tsx';
import { createServerModel, type ServerModel, type ServerState } from './server-model.ts';
import type { HomeServerAddress } from './types.ts';

/** The field's placeholder, the same in every language. */
const EXAMPLE = 'salon.example';

const WRONG = {
  'not-an-address': 'server.wrong.address',
  'not-salon': 'server.wrong.salon',
  unreachable: 'server.wrong.unreachable',
  offline: 'server.wrong.offline',
  'not-kept': 'server.wrong.kept',
} as const satisfies Record<NonNullable<ServerState['wrong']>, MessageKey>;

/** Wrong in itself: the field is where to go. */
const IN_THE_FIELD: readonly ServerState['wrong'][] = [
  'not-an-address',
  'not-salon',
  'unreachable',
];

const PROGRESS = {
  asking: 'server.asking',
  kept: 'server.kept',
  removed: 'server.removed',
} as const;

function ServerView({ model }: ScreenProps<ServerModel>) {
  const { t } = useTranslator();
  const mode = useUiMode();
  const touch = mode === 'touch';
  const { engine, scoped } = useFocusEngine();
  const { text, step, wrong } = useStore(model.state);
  /** In the slot on touch, as the account form's key. */
  const keyId = touch ? `${TABLE_SCOPE}/use` : scoped('use');
  const removing = model.isRemoving();
  const busy = step !== 'typing';
  const label = t(step === 'asking' ? PROGRESS.asking : removing ? 'server.remove' : 'server.use');
  const isEmpty = text.trim() === '' && !removing;

  const told = useRef(wrong);
  useEffect(() => {
    if (told.current === wrong) return;
    told.current = wrong;
    if (IN_THE_FIELD.includes(wrong) && engine.focused.get()?.id === keyId) {
      engine.focus(scoped('address'));
    }
  }, [wrong, engine, scoped, keyId]);

  useTableSlot(
    touch
      ? {
          overKeyboard: true,
          main: {
            id: 'use',
            icon: 'check',
            label,
            disabled: busy || isEmpty,
            onPress: () => model.submit(),
          },
        }
      : null,
  );
  return (
    <section class={cx(styles.page, mode !== 'tv' && styles.pageNarrow)}>
      <div>
        <FocusZone id="page" layout="column" defaultChild="form">
          <PageTop mode={mode} title={t('server.title')} onBack={() => model.back()} />
          <p class={styles.lead}>{t('server.lead')}</p>
          <FocusZone
            id="form"
            layout="column"
            order={1}
            defaultChild="address"
            reveal={pageReveal}
            class={styles.fields}
          >
            <TextField
              id="address"
              focus={{ order: 0 }}
              type="url"
              label={t('server.address')}
              placeholder={EXAMPLE}
              value={text}
              disabled={busy}
              autoComplete="off"
              hint={t('server.address.hint')}
              onInput={(value) => model.type(value)}
              onCommit={() => {
                engine.focus(keyId);
                if (!model.isRemoving()) model.submit();
              }}
              {...(wrong === null ? {} : { error: t(WRONG[wrong]) })}
            />
            {!touch && (
              <div>
                <Button
                  id="use"
                  focus={{ order: 1 }}
                  variant="primary"
                  label={label}
                  class={styles.submit}
                  disabled={isEmpty}
                  {...(isEmpty ? { reason: t('server.empty') } : {})}
                  loading={busy}
                  onPress={() => model.submit()}
                />
              </div>
            )}
            {step !== 'typing' && <Notice live text={t(PROGRESS[step])} />}
          </FocusZone>
        </FocusZone>
      </div>
    </section>
  );
}

export function serverScreen(server: HomeServerAddress): ScreenModule {
  return defineScreen({
    createModel: (ctx) => createServerModel(ctx, server),
    View: ServerView,
  });
}
