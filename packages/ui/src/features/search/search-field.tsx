// Search's one field (US-37; 05 §4.10, §4.2): a magnifier, the text, ✕; on touch Cancel beside it while
// it is edited; under it the thin bar of a search that takes time. Of its own, not the kit's TextField,
// which is a form's: its label over it, its hint under it, one line of a page.
// - TV: focused, then edited on OK, as every field there (05 §4.2). The laptop: the focus writes at
//   once. Touch: a tap opens the keyboard; its Search key, Cancel or a scroll of the results closes it.
// - The text as typed, `dir="auto"`: French, Arabic or English (US-38).
import { SEARCH_LIMITS } from '@salon/core/app';
import type { InputEvent } from '@salon/core/ports';
import type { ActionResult } from '@salon/focus';
import { useRef, useState } from 'preact/hooks';
import { Button } from '../../components/button.tsx';
import { cx, useControl } from '../../components/control.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import { Icon } from '../../icons/index.ts';
import { useUiMode } from '../../shell/context.ts';
import { useStore } from '../../shell/use-store.ts';
import { FOCUS_RING_CLASSES, INTERACTION_CLASSES } from '../../styles/index.ts';
import type { SearchModel } from './search-model.ts';
import styles from './search.module.css';

/** The field's local focus ID. */
export const FIELD = 'field';

/** A press on ✕ or Cancel leaves the DOM focus, and so the keyboard, where it is. */
const keepFocus = (event: Event): void => event.preventDefault();

export function SearchField({ model }: { readonly model: SearchModel }) {
  const { t } = useTranslator();
  const mode = useUiMode();
  const text = useStore(model.text);
  const slow = useStore(model.slow);
  const box = useRef<HTMLElement | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const [isEdited, setEdited] = useState(false);
  const editing = (): boolean =>
    input.current !== null && input.current.ownerDocument.activeElement === input.current;
  const edit = (): void => input.current?.focus({ preventScroll: true });
  /** The text is asked at once, and the keyboard goes. */
  const submit = (): void => {
    model.submit();
    if (mode === 'touch') input.current?.blur();
    else if (mode === 'tv') box.current?.focus({ preventScroll: true });
  };
  const onAction = (event: InputEvent): ActionResult => {
    const { action, phase } = event;
    if (!editing()) {
      if (action !== 'ok') return undefined;
      if (phase === 'down') edit();
      return true;
    }
    if (action === 'ok') {
      if (phase === 'down') submit();
      return true;
    }
    // The caret's keys; on the laptop Up and Down leave a field of one line.
    const isCaret = action === 'left' || action === 'right' || mode === 'tv';
    return isCaret ? 'native' : undefined;
  };
  const onBack = (): boolean => {
    if (mode !== 'tv' || !editing()) return false;
    box.current?.focus({ preventScroll: true });
    return true;
  };
  const control = useControl(FIELD, { order: 0 }, { onAction, onBack });
  const setBox = useRef((element: HTMLElement | null): void => {
    box.current = element;
    control(element);
  });
  const clear = (): void => {
    model.type('');
    edit();
  };
  return (
    <form
      role="search"
      class={styles.field}
      action="#"
      onSubmit={(event) => {
        // A keyboard whose Search key comes as no key at all sends the form instead.
        event.preventDefault();
        submit();
      }}
    >
      <div
        ref={setBox.current}
        class={cx(
          styles.box,
          FOCUS_RING_CLASSES.ring,
          FOCUS_RING_CLASSES.fill,
          INTERACTION_CLASSES.control,
        )}
        tabIndex={-1}
        onClick={(event) => {
          if (event.target !== input.current) edit();
        }}
        onFocus={(event) => {
          if (mode === 'desktop' && event.target === box.current) edit();
        }}
      >
        <Icon name="search" />
        <input
          ref={input}
          class={styles.input}
          type="text"
          role="searchbox"
          inputMode="search"
          enterkeyhint="search"
          aria-label={t('search.field')}
          placeholder={t('search.placeholder')}
          maxLength={SEARCH_LIMITS.maxQueryLength}
          value={text}
          dir="auto"
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellcheck={false}
          onInput={(event) => model.type(event.currentTarget.value)}
          onFocus={() => {
            setEdited(true);
            model.among(false);
          }}
          onBlur={() => setEdited(false)}
        />
        {text !== '' && (
          <button
            type="button"
            class={styles.clear}
            tabIndex={-1}
            aria-label={t('search.clear')}
            onMouseDown={keepFocus}
            onClick={(event) => {
              event.stopPropagation();
              clear();
            }}
          >
            <Icon name="close" />
          </button>
        )}
        <span class={cx(styles.busy, slow && styles.running)} aria-hidden="true" />
      </div>
      {mode === 'touch' && isEdited && (
        <span class={styles.cancel} onMouseDown={keepFocus}>
          <Button
            id="cancel"
            label={t('search.cancel')}
            variant="ghost"
            onPress={() => {
              model.type('');
              input.current?.blur();
            }}
          />
        </span>
      )}
    </form>
  );
}
