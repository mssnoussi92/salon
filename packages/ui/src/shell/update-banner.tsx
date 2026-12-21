// The banners at the top of Home (05 §4.5 item 1, §4.14.1 "Banner", §5.4, §8.2): at most two,
// most urgent first: the account in use's (US-09, a feature's `HomeBanner`), then "Update
// available" (CORE-13; PRD US-62 AC4; §4.16), the kit's Banner, "A new version of Salon is
// ready." with Reload now and ✕. The UpdateService decides when it shows (Home only, never while
// something plays); this draws it. A banner never takes the focus: in their own scope between the
// header's and the screen's, Up from Home's first row reaches them and Up again the tabs, Down
// from the tabs reaches them and Down again the screen. ✕ gives the focus to the screen's
// remembered row.
import type { ComponentChildren } from 'preact';
import { Banner } from '../components/feedback.tsx';
import { useTranslator } from '../i18n/use-translator.ts';
import { FocusScope } from './focus/index.ts';
import { BANNER_SCOPE } from './header/header-model.ts';
import styles from './shell.module.css';
import type { ShellUpdates } from './types.ts';

/** Between the header (-1) and every screen (0) in the engine's root column (05 §5.4 Home row). */
const BANNER_ORDER = -0.5;

/** Under the accounts' banners, 0 and 1 from the top (`HomeBanner`). */
const UPDATE_ORDER = 2;

/** The banners' scope and row, full width between the header and the screen. */
export function BannerHost(props: {
  readonly hidden: boolean;
  readonly children: ComponentChildren;
}) {
  return (
    <FocusScope scope={BANNER_SCOPE} order={BANNER_ORDER}>
      {/* Hidden from screen readers while a dialog covers it, as the screen is. */}
      <div class={styles.bannerHost} aria-hidden={props.hidden ? true : undefined}>
        {props.children}
      </div>
    </FocusScope>
  );
}

export function UpdateBanner(props: { readonly updates: ShellUpdates }) {
  const { t } = useTranslator();
  const { updates } = props;
  return (
    <Banner
      id="update"
      order={UPDATE_ORDER}
      kind="info"
      text={t('shell.update.text')}
      actions={[
        {
          id: 'update.reload',
          label: t('shell.update.reload'),
          icon: 'refresh',
          onPress: () => updates.reload(),
        },
      ]}
      onDismiss={() => updates.dismiss()}
    />
  );
}
