// The screen of a tab no feature has taken yet (UI-07; 05 §4.15.2, P6: never a dead end): the
// section's icon, why it is empty, and one action, Go to Home. A lazy chunk, like every screen;
// a feature that registers the section's path replaces it (packages/ui/DESIGN.md §2).
import { EmptyState } from '../../components/feedback.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import { Icon } from '../../icons/index.ts';
import { defineScreen } from '../screen.ts';
import type { ScreenModel, ScreenModule, ScreenProps, TopSection } from '../types.ts';
import styles from './coming-soon.module.css';
import { sectionDef } from './sections.ts';

interface ComingSoonModel extends ScreenModel {
  readonly section: keyof typeof SOON;
  /** Opens Home, the one section that always exists. */
  home(): void;
}

const SOON = {
  home: 'header.soon.home',
  live: 'header.soon.live',
  movies: 'header.soon.movies',
  series: 'header.soon.series',
  settings: 'header.soon.settings',
} as const satisfies Readonly<Record<Exclude<TopSection, 'search'>, string>>;

function ComingSoonView({ model }: ScreenProps<ComingSoonModel>) {
  const { t } = useTranslator();
  const { section } = model;
  return (
    <section class={styles.soon}>
      <span class={styles.soonIcon}>
        <Icon name={sectionDef(section).icon} size="feature" />
      </span>
      <EmptyState
        text={t(SOON[section])}
        secondary={t('header.soon.more')}
        {...(section === 'home'
          ? {}
          : {
              action: {
                id: 'home',
                label: t('header.soon.action'),
                icon: 'home',
                onPress: () => model.home(),
              },
            })}
      />
    </section>
  );
}

/** The "coming soon" screen of `section`. */
export function comingSoonScreen(section: keyof typeof SOON): ScreenModule {
  return defineScreen<ComingSoonModel>({
    createModel: (ctx) => ({
      section,
      home: () => void ctx.navigation.navigate(sectionDef('home').path),
      dispose: () => undefined,
    }),
    View: ComingSoonView,
  });
}
