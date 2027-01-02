// The laptop's line at the top (UI-13b; 05 §3.2, §4.4; stage/top-line.tsx): it lies on the wall and stays
// where it is while the page scrolls under it.
import { useEffect, useState } from 'preact/hooks';
import { cx } from '../../components/control.ts';
import type { HeaderModel } from '../header/header-model.ts';
import { TopLine as Line } from '../stage/top-line.tsx';
import { useMediaQuery } from '../touch-layout.ts';
import styles from './desktop.module.css';

/** A window too narrow for the sections' words (French, 05 §7.6): their icons, the words for readers. */
const ICONS_QUERY = '(max-width: 799.98px)';

const LOOK = {
  brand: styles.brand,
  bar: styles.bar,
  sections: styles.sections,
  accounts: styles.accounts,
  accountsIcon: styles.accountsIcon,
  accountsWords: styles.accountsWords,
  accountsAll: styles.accountsAll,
  mark: styles.mark,
  danger: styles.danger,
  clock: styles.clock,
};

/** The page has left its top: the line then has the wall behind it, so that nothing shows through. */
function useScrolled(): boolean {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const follow = (): void => setScrolled(window.pageYOffset > 0);
    follow();
    addEventListener('scroll', follow, { passive: true });
    return () => removeEventListener('scroll', follow);
  }, []);
  return scrolled;
}

export function TopLine({ model }: { readonly model: HeaderModel }) {
  const line = cx(styles.line, useScrolled() && styles.grounded);
  return <Line model={model} look={{ ...LOOK, line }} icons={useMediaQuery(ICONS_QUERY, false)} />;
}
