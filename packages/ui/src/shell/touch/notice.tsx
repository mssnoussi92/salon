// The notice under the title (UI-13c; 05 §4.5 item 4): one line that opens a sheet, a pill 48 px high with
// its icon and a chevron: an account that ends (`useNoticeLine`), or an update. In the page's flow.
import { cx, useControl } from '../../components/control.ts';
import { lineDir } from '../../i18n/bidi.ts';
import { Icon } from '../../icons/index.ts';
import { FOCUS_RING_CLASSES, INTERACTION_CLASSES } from '../../styles/index.ts';
import type { NoticeLine } from '../stage/types.ts';
import styles from './touch.module.css';

export function TouchNotice({ line }: { readonly line: NoticeLine }) {
  const { icon, text } = line;
  const ref = useControl('notice', {});
  return (
    <button
      ref={ref}
      type="button"
      class={cx(
        styles.notice,
        FOCUS_RING_CLASSES.ring,
        FOCUS_RING_CLASSES.fill,
        INTERACTION_CLASSES.control,
      )}
      onClick={() => line.onOpen()}
    >
      <span
        class={cx(
          styles.noticeMark,
          icon === 'alert' && styles.danger,
          icon === 'refresh' && styles.info,
        )}
      >
        <Icon name={icon} />
      </span>
      <span class={styles.noticeText} dir={lineDir(text)}>
        {text}
      </span>
      <Icon name="chevron-end" />
    </button>
  );
}
