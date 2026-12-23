// The live info banner (US-20, US-23a; 05 §4.11.3, §4.11.6, §8.2 `InfoBanner`, passive variant):
// the channel's number, logo and name with the time of day at the end, for 4 s each time a channel
// starts or a zap is pressed (US-23 AC1), within the press and before the video starts; "Starting…"
// in it after 500 ms while the channel starts. It sits at the bottom of the safe area, above the
// live controls' row when they show, and never takes the focus or a tap: a second Up zaps again.
// In TV mode, a device's first 10 zaps carry a line under it with the keys that work here (05
// §4.11.3): ▲ ▼ change channel, OK channel list, and ◄ last channel once there is one to go back
// to (US-22). Read politely by screen readers (05 §7.3): the number, the name and the programmes;
// the clock, the bar and the keys are for the eye.
// Now/next (US-23b; 05 §4.11.3) under the name when the controller's banner carries some
// (`ChannelBanner.nowNext`, asked for the channel of each press, live/now-next.ts): "Now 20:00–21:00
// Studio Show ▓▓▓▓░░ 38 min left" and "Next 21:00 Late Edition", in the device's time and the
// interface language's format, moved on with the banner's clock. Without them nothing takes their
// place (US-23 AC3: no empty boxes), so "Starting…" sits beside the name, never on a line of its
// own that would come and go above the programmes; a phone held upright has it under the name, on a
// line the card keeps whether it is there or not (CHORE-PLAYER-15). On touch
// they take the card's whole width under the logo, as the phone's wireframe draws them (05
// §4.11.4), so the titles keep their room beside a narrow column; under 600 px wide each title
// takes a row of its own under its tag and time (player.module.css).
// With two or more saved accounts, the name carries the source line (US-65; 05 §4.11.3):
// " · ‹nickname›", the account the channel plays from. On touch the name is the one cut, not the
// account, which on a phone held upright has a line across the card under the name, "Starting…" and
// the clock at its end (BUG-PLY-14, CHORE-PLAYER-15; player.module.css).
import type { Programme } from '@salon/core/domain';
import { Artwork } from '../../components/artwork.tsx';
import { cx } from '../../components/control.ts';
import { Spinner } from '../../components/spinner.tsx';
import { Thread } from '../../components/thread.tsx';
import { ProviderText } from '../../i18n/provider-text.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useStore } from '../../shell/use-store.ts';
import { UTILITY_CLASSES } from '../../styles/index.ts';
import { leftAt, nowNextAt, progressAt } from '../live/programmes.ts';
import { KeyHint, type KeyHintItem } from './key-hint.tsx';
import type { PlayerModel, PlayerView } from './player-model.ts';
import styles from './player.module.css';
import { SourceLine } from './sources.tsx';

const { tabularNums, truncate } = UTILITY_CLASSES;

export interface ChannelBannerProps {
  readonly model: PlayerModel;
  readonly view: PlayerView;
  /** The live controls' bottom row shows: the banner sits above it. */
  readonly raised: boolean;
}

/** The keys that work on the live picture now (05 §4.11.3 UX-9), as the hint names them. */
function BannerKeys({ model }: { readonly model: PlayerModel }) {
  const { t } = useTranslator();
  const last = useStore(model.lastWatched);
  const keys: KeyHintItem[] = [];
  if (model.canZap) keys.push(['▲ ▼', t('player.banner.hint.zap')]);
  if (model.guide !== null) keys.push([t('player.guide.key.ok'), t('player.banner.hint.list')]);
  if (last !== null) keys.push(['◄', t('player.banner.hint.last')]);
  if (keys.length === 0) return null;
  return <KeyHint keys={keys} class={styles.bannerHint} />;
}

/**
 * The programme on now (its times, its title, the bar and what is left) and the next one's start and
 * title, as two rows of one grid, so the titles line up under each other; nothing without either.
 */
function BannerProgrammes(props: {
  readonly programmes: readonly Programme[] | undefined;
  readonly at: number;
}) {
  const { t, format } = useTranslator();
  const { at } = props;
  const { now: on, next } = nowNextAt(props.programmes, at);
  if (on === undefined && next === undefined) return null;
  return (
    <span class={styles.programmes}>
      {on !== undefined && (
        <>
          <span class={styles.programmeTag}>{t('live.now')}</span>
          <span class={cx(styles.programmeTime, tabularNums)}>
            {t('live.span', format.time(on.start), format.time(on.end))}
          </span>
          <ProviderText text={on.title} as="span" class={cx(styles.programmeTitle, truncate)} />
          <span class={styles.programmeProgress} aria-hidden="true">
            <Thread at={progressAt(on, at)} size="small" class={styles.programmeBar} />
            <span class={cx(styles.programmeLeft, tabularNums)}>
              {t('live.left', format.duration(leftAt(on, at)))}
            </span>
          </span>
        </>
      )}
      {next !== undefined && (
        <>
          <span class={styles.programmeTag}>{t('live.next')}</span>
          <span class={cx(styles.programmeTime, tabularNums)}>{format.time(next.start)}</span>
          <ProviderText text={next.title} as="span" class={cx(styles.programmeTitle, truncate)} />
        </>
      )}
    </span>
  );
}

export function ChannelBannerBar({ model, view, raised }: ChannelBannerProps) {
  const { t, format } = useTranslator();
  const banner = useStore(model.banner);
  const at = useStore(model.timeOfDay);
  const hint = useStore(model.keyHint) && model.uiMode === 'tv';
  const below = model.uiMode === 'touch';
  return (
    <div class={styles.bannerBar} data-raised={raised ? '' : undefined} role="status">
      {banner !== null && (
        <div class={styles.bannerStack}>
          <div class={styles.banner}>
            <span class={cx(styles.bannerNumber, tabularNums)}>
              {banner.num === undefined ? '' : banner.num}
            </span>
            <span class={styles.bannerLogo}>
              <Artwork
                name={banner.title}
                shape="logo"
                width={128}
                height={72}
                src={banner.image}
              />
            </span>
            <span class={styles.bannerWords}>
              <span class={styles.bannerHead}>
                <ProviderText
                  text={banner.title}
                  as="span"
                  class={cx(styles.bannerName, truncate)}
                />
                <SourceLine model={model} class={styles.bannerSource} />
                {view.s === 'starting' && (
                  <span class={cx(styles.bannerState, styles.delayed)}>
                    <Spinner size="inline" delayed={false} />
                    <span>{t('player.starting')}</span>
                  </span>
                )}
                <span class={cx(styles.bannerClock, tabularNums)} aria-hidden="true">
                  {format.time(at)}
                </span>
              </span>
              {!below && <BannerProgrammes programmes={banner.nowNext} at={at} />}
            </span>
            {below && <BannerProgrammes programmes={banner.nowNext} at={at} />}
          </div>
          {hint && <BannerKeys model={model} />}
        </div>
      )}
    </div>
  );
}
