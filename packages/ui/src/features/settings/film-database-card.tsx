// About → Film database (CMP-06, US-73 AC6; 05 §4.12): whose facts Salon uses, there only when the
// home server says that it has a key. The last of About, so that nothing moves when the answer
// comes. It takes the focus as a licence's card does, so that a remote brings it on screen, and does
// nothing on OK. A chunk of Settings' own: nothing of it is in the first download but its words.
import { cx } from '../../components/control.ts';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useFocusEngine, useFocusItem } from '../../shell/focus/index.ts';
import { FOCUS_RING_CLASSES } from '../../styles/index.ts';
import styles from './settings.module.css';
import logo from './tmdb-logo.svg';

/** TMDB's own words, which its terms ask for: never translated, never changed (CMP-06 §9). */
const TMDB_NOTICE =
  'This product uses TMDB and the TMDB APIs but is not endorsed, certified, or otherwise approved by TMDB.';

/** Read, not opened: a TV has no way back from another site. */
const TMDB_ADDRESS = 'www.themoviedb.org';

export function FilmDatabaseCard({ id }: { readonly id: string }) {
  const { t } = useTranslator();
  const titleId = `${useFocusEngine().scoped(id)}-title`;
  const ref = useFocusItem(id);
  return (
    <section
      ref={ref}
      tabIndex={-1}
      class={cx(styles.films, FOCUS_RING_CLASSES.ring, FOCUS_RING_CLASSES.fill)}
      aria-labelledby={titleId}
    >
      <div class={styles.filmsTop}>
        <p id={titleId} class={styles.filmsTitle}>
          {t('diagnostics.fact.films')}
        </p>
        {/* TMDB's own file, never changed: SEC-08 knows it by its hash (ADR-0001 §1). */}
        <img class={styles.filmsLogo} src={logo} alt={t('settings.films.logo')} />
      </div>
      <p class={styles.filmsText}>{t('settings.films.use')}</p>
      <p class={styles.filmsText} lang="en" dir="ltr">
        {TMDB_NOTICE}
      </p>
      <p class={styles.filmsText} dir="ltr">
        {TMDB_ADDRESS}
      </p>
    </section>
  );
}
