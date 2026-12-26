// The first line of Settings and of its pages one level down (UI-19; 05 §3.6, P4): on touch the frame's
// title line has the title and ‹ Back, and the page a heading for screen readers; on the laptop ‹ Back and
// the title; on the TV the title, its remote having a Back key.
import type { UiMode } from '@salon/core/ports';
import { Button } from '../../components/button.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useTitleLine } from '../../shell/stage/use-stage.ts';
import { UTILITY_CLASSES } from '../../styles/index.ts';
import styles from './page-top.module.css';

export interface PageTopProps {
  readonly mode: UiMode;
  readonly title: string;
  readonly titleId?: string;
  readonly onBack: () => void;
  /** On touch too, ‹ Back is `onBack`: a step inside the page, not the page before. */
  readonly inside?: boolean;
}

export function PageTop({ mode, title, titleId, onBack, inside = false }: PageTopProps) {
  const { t } = useTranslator();
  const touch = mode === 'touch';
  useTitleLine(touch ? { title, ...(inside ? { onBack } : {}) } : null);
  if (touch) {
    return (
      <h1 id={titleId} class={UTILITY_CLASSES.visuallyHidden}>
        {title}
      </h1>
    );
  }
  return (
    <div class={styles.top}>
      {mode === 'desktop' && (
        <div class={styles.back}>
          <Button
            id="back"
            label={t('settings.back')}
            icon="back"
            variant="ghost"
            onPress={onBack}
          />
        </div>
      )}
      <h1 id={titleId} class={styles.title}>
        {title}
      </h1>
    </div>
  );
}
