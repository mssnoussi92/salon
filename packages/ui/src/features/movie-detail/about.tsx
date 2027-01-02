// "About this film", "About this series" (UI-16; 05 §4.8): everything the provider says of it, in one sheet
// with the same content on every device, so that the page itself keeps one main thing. A part that is
// missing is left out, its heading too (US-27 AC3). The text is one block that has the focus: Up and Down
// scroll it by three lines, Back closes.
import type { LanguageChip } from '@salon/core/domain';
import type { InputEvent, ReadableStore } from '@salon/core/ports';
import type { ActionResult } from '@salon/focus';
import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { chipNames, TagChip } from '../../components/badges.tsx';
import { cx, useControl } from '../../components/control.ts';
import { SideSheet } from '../../components/side-sheet.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useUiMode } from '../../shell/context.ts';
import { useFocusEngine } from '../../shell/focus/index.ts';
import type { Overlays } from '../../shell/types.ts';
import { useStore } from '../../shell/use-store.ts';
import { FOCUS_RING_CLASSES, UTILITY_CLASSES } from '../../styles/index.ts';
import styles from './more-menu.module.css';

export interface AboutFacts {
  readonly title: string;
  readonly plot?: string | undefined;
  /** All of them: the wall has room for two. */
  readonly genre?: string | undefined;
  readonly director?: string | undefined;
  readonly cast?: string | undefined;
  readonly languages?: readonly LanguageChip[];
  /** The other tags its clean title lost: `4K`, `MULTI` (US-29 AC3). */
  readonly tags?: readonly string[];
  /** The provider's own name, when it differs (US-27 AC4). */
  readonly rawName?: string | undefined;
  /** With two or more saved accounts. */
  readonly account?: string | null;
}

const SHEET = 'about';
const TITLE = `${SHEET}-title`;
/** What one press of Up or Down moves the text by. */
const LINES = 3;

/** One press of an arrow over the text; not used up at its ends, where there is nothing more to show. */
function scroll(text: HTMLElement, event: InputEvent): ActionResult {
  if (event.action !== 'up' && event.action !== 'down') return undefined;
  if (event.phase === 'up') return undefined;
  const box = text.parentElement?.parentElement;
  if (box == null) return undefined;
  const before = box.scrollTop;
  const line = Number.parseFloat(getComputedStyle(text).lineHeight) || 24;
  box.scrollTop = before + (event.action === 'down' ? 1 : -1) * LINES * line;
  return box.scrollTop !== before;
}

function Part(props: { readonly label: string; readonly children: ComponentChildren }) {
  return (
    <div class={styles.part}>
      <dt class={UTILITY_CLASSES.secondary}>{props.label}</dt>
      <dd class={styles.value}>{props.children}</dd>
    </div>
  );
}

const Provided = ({ text }: { readonly text: string }) => <bdi dir="auto">{text}</bdi>;

function Text({ facts }: { readonly facts: ReadableStore<AboutFacts> }) {
  const { t } = useTranslator();
  const { engine, scoped } = useFocusEngine();
  const {
    plot,
    genre,
    director,
    cast,
    languages = [],
    tags = [],
    rawName,
    account,
  } = useStore(facts);
  const tv = useUiMode() === 'tv';
  const id = `${SHEET}.text`;
  const text = useRef<HTMLDivElement | null>(null);
  const ref = useControl(id, {
    order: 0,
    onAction: (event) => (text.current === null ? undefined : scroll(text.current, event)),
  });
  // The sheet has no row to enter on, and its text is what one came for: once the shell has given the
  // sheet the focus, in this same commit.
  useLayoutEffect(() => {
    let here = true;
    queueMicrotask(() => {
      if (here) engine.focus(scoped(id));
    });
    return () => {
      here = false;
    };
  }, [engine, scoped, id]);
  return (
    <div
      ref={(element) => {
        text.current = element;
        ref(element);
      }}
      tabIndex={-1}
      // The TV's sheet has no other stop: a ring around all of it would say nothing.
      class={cx(styles.text, !tv && FOCUS_RING_CLASSES.ring)}
    >
      {plot !== undefined && (
        <p class={styles.plot} dir="auto">
          {plot}
        </p>
      )}
      <dl class={styles.parts}>
        {genre !== undefined && (
          <Part label={t('movie.about.genre')}>
            <Provided text={genre} />
          </Part>
        )}
        {director !== undefined && (
          <Part label={t('movie.director')}>
            <Provided text={director} />
          </Part>
        )}
        {cast !== undefined && (
          <Part label={t('movie.cast')}>
            <Provided text={cast} />
          </Part>
        )}
        {languages.length > 0 && (
          <Part label={t('movie.about.languages')}>{chipNames(languages, t)}</Part>
        )}
        {tags.length > 0 && (
          <Part label={t('movie.about.version')}>
            {tags.map((tag) => (
              <span key={tag} class={styles.tag}>
                <TagChip text={tag} />
              </span>
            ))}
          </Part>
        )}
        {rawName !== undefined && (
          <Part label={t('movie.raw.name')}>
            <Provided text={rawName} />
          </Part>
        )}
        {account != null && (
          <Part label={t('movie.about.account')}>
            <Provided text={account} />
          </Part>
        )}
      </dl>
    </div>
  );
}

/** Opens the sheet; what comes while it is open (the details) comes into it. */
export function openAbout(overlays: Overlays, facts: ReadableStore<AboutFacts>): void {
  overlays.openDialog({
    labelledBy: TITLE,
    render: (close) => (
      <SideSheet
        id={SHEET}
        titleId={TITLE}
        title={facts.get().title}
        groups={[{ id: 'text', body: <Text facts={facts} /> }]}
        onClose={close}
      />
    ),
  });
}
