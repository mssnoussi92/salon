// The one line under the top line, on the TV and the laptop (UI-13b b8; 05 §4.5 items 4 and 5): a pill
// with its icon that opens a sheet: an account that ends, or an update. It never takes the focus: between
// the line and the screen in the engine's root column, Up from the screen's first line reaches it, Up
// again the sections (05 §5.4). It moves nothing: it stands on the wall between the line and the words,
// and only a stage with no wall there keeps it a place on its table (tv/frame.module.css).
import { cx, useControl } from '../../components/control.ts';
import { lineDir } from '../../i18n/bidi.ts';
import { Icon } from '../../icons/index.ts';
import { FOCUS_RING_CLASSES, INTERACTION_CLASSES, UTILITY_CLASSES } from '../../styles/index.ts';
import { useApp, useUiMode } from '../context.ts';
import { FocusScope, FocusZone } from '../focus/index.ts';
import { BANNER_ORDER, BANNER_SCOPE } from '../header/header-model.ts';
import { useStore } from '../use-store.ts';
import type { NoticeLine } from './types.ts';
import styles from './wall.module.css';
import { toTop } from './wall.tsx';

function Pill({ line }: { readonly line: NoticeLine }) {
  const { icon, text } = line;
  const tv = useUiMode() === 'tv';
  return (
    <button
      ref={useControl('notice', {})}
      type="button"
      class={cx(
        styles.notice,
        FOCUS_RING_CLASSES.ring,
        tv && FOCUS_RING_CLASSES.fill,
        INTERACTION_CLASSES.control,
      )}
      aria-haspopup="dialog"
      onClick={() => line.onOpen()}
    >
      <span
        class={cx(
          styles.noticeMark,
          icon === 'warning' && styles.warning,
          icon === 'alert' && styles.danger,
        )}
      >
        <Icon name={icon} />
      </span>
      <span class={UTILITY_CLASSES.truncate} dir={lineDir(text)}>
        {text}
      </span>
    </button>
  );
}

export function WallNotice({ line }: { readonly line: NoticeLine }) {
  const covered = useStore(useApp().overlays.dialogOpen);
  return (
    <FocusScope scope={BANNER_SCOPE} order={BANNER_ORDER}>
      <div class={styles.noticePlace} aria-hidden={covered ? true : undefined}>
        <FocusZone id="line" layout="row" reveal={toTop}>
          <Pill line={line} />
        </FocusZone>
      </div>
    </FocusScope>
  );
}
