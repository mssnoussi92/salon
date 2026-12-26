// A rail's category options (US-48, folded into US-63: US-63b; 05 §4.6, §4.7, §4.16, §5.8): the
// ⋯ menu of a Live TV, Movies or Series category, whose one action, **Hide this category**, is the
// same as unticking it in Settings → Content languages (US-63 AC5): the screen's model writes the
// override, selects the next category and says where it comes back (US-48 AC2). Favourites is the
// library's, not the provider's, and has none.
// - Keys and the mouse: ⋯ Category options in the toolbar, for the selected category (05 §4.6,
//   §4.7), a panel the shell centres with **Hide this category** focused and Cancel; Back closes it
//   (05 §5.2 row 2). The mouse also has the context menu (a right click) on any category of the rail
//   or the phone's category sheet.
// - Touch: ⋯ in the header (05 §4.6, §4.7 phone frames: at the end of Live's count line, of the
//   Category ▾ line in Movies and Series), and a long press on a category in the category sheet or
//   the rail (05 §5.8: "Long press on a card or category: Opens its ⋯ menu"), the kit's Sheet with
//   its ✕.
// The menu is movie-detail's action menu (as Home's Continue watching cards have it); the long press
// is Home's (one gesture across the app). Imported by the Live TV and browse screens' chunks.
import type { Category } from '@salon/core/domain';
import { useRef, useState } from 'preact/hooks';
import { Button } from '../../components/button.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useApp, useUiMode } from '../../shell/context.ts';
import { indexAt, useLongPress, type LongPressHandlers } from '../home/long-press.ts';
import { openActionMenu } from '../movie-detail/more-menu.tsx';

/** The menu's trap and the prefix of its actions' focus IDs. */
const CATEGORY_OPTIONS = 'category-options';

/** The toolbar's ⋯ focus ID (05 §5.4: "Up from the first row → toolbar"). */
const OPTIONS_ID = 'options';

/** A category of a rail: a provider's, or one across several accounts (US-67). */
interface Named {
  readonly name: string;
}

/**
 * Opens the options of a category (`onClose`: however the menu closes). Hide this category is
 * first, so on TV it takes one OK; on TV and the desktop, Cancel follows (05 §4.16); the phone's
 * Sheet has its ✕ for that. `nameOf`: its name as shown, when it isn't the provider's.
 */
export function useCategoryOptions<C extends Named = Category>(
  hide: (category: C) => void,
  nameOf: (category: C) => string = ({ name }) => name,
): (category: C, onClose?: () => void) => void {
  const { t } = useTranslator();
  const { overlays } = useApp();
  const sheet = useUiMode() === 'touch';
  return (category, onClose) => {
    openActionMenu(overlays, {
      id: CATEGORY_OPTIONS,
      title: nameOf(category),
      sheet,
      ...(onClose === undefined ? {} : { onClose }),
      actions: [
        {
          key: 'hide',
          label: t('languages.options.hide'),
          icon: 'eye-off',
          onPress: () => hide(category),
        },
        ...(sheet
          ? []
          : [
              {
                key: 'cancel',
                label: t('languages.options.cancel'),
                icon: 'close' as const,
                onPress: () => undefined,
              },
            ]),
      ],
    });
  };
}

/** ⋯ Category options (05 §4.6, §4.7): the selected category's menu, from the toolbar. */
export function CategoryOptionsButton<C extends Named>(props: {
  readonly category: C;
  readonly hide: (category: C) => void;
  readonly nameOf?: (category: C) => string;
}) {
  const { t } = useTranslator();
  const open = useCategoryOptions(props.hide, props.nameOf);
  const [expanded, setExpanded] = useState(false);
  return (
    <Button
      id={OPTIONS_ID}
      label={t('languages.options')}
      icon="more"
      iconOnly
      variant="ghost"
      haspopup="menu"
      expanded={expanded}
      onPress={() => {
        setExpanded(true);
        open(props.category, () => setExpanded(false));
      }}
    />
  );
}

/**
 * The long press (touch) and the context menu (a mouse's right click) on a list of categories: the
 * options of the category under the pointer, found by its row's `data-focus-index`. Spread on the
 * list's box. A touch's own context menu (Android's long press) belongs to the long press: once it
 * has opened the menu, the browser's stays shut and nothing opens twice.
 */
export function useCategoryPress<C>(
  categoryAt: (index: number) => C | undefined,
  open: (category: C) => void,
): LongPressHandlers {
  const fire = (index: number): void => {
    const category = categoryAt(index);
    if (category !== undefined) open(category);
  };
  const long = useLongPress(fire);
  /** The last press was a finger's: its context menu is the long press's, never a second menu. */
  const finger = useRef(false);
  return {
    ...long,
    onPointerDown(event) {
      finger.current = event.pointerType === 'touch';
      long.onPointerDown(event);
    },
    onContextMenu(event) {
      long.onContextMenu(event);
      if (event.defaultPrevented) return;
      const index = indexAt(event.target);
      if (index === undefined || categoryAt(index) === undefined) return;
      // Over a category the browser's own menu stays shut.
      event.preventDefault();
      if (!finger.current) fire(index);
    },
  };
}
