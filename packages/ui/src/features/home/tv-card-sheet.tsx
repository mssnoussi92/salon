// A card of "Continue" on the TV, OK held (J13, US-34b; 05 §4.5, §6.3): the actions that its ⋯ has on the
// other devices, in a side sheet. A shortcut, and only that: a short OK goes on with the card as ever. A row
// closes the sheet, then acts.
import { SideSheet } from '../../components/side-sheet.tsx';
import { useApp } from '../../shell/context.ts';
import { CARD_MENU, useCardActions } from './card-actions.ts';
import type { HomeModel } from './home-model.ts';
import { cardFacts } from './rows.ts';
import type { ContinueItem } from './types.ts';

const TITLE_ID = `${CARD_MENU}-title`;

export function useTvCardSheet(model: HomeModel): (item: ContinueItem) => void {
  const { overlays } = useApp();
  const actionsOf = useCardActions(model);
  return (item) => {
    const actions = actionsOf(item);
    overlays.openDialog({
      labelledBy: TITLE_ID,
      render: (close) => (
        <SideSheet
          id={CARD_MENU}
          titleId={TITLE_ID}
          title={cardFacts(item).title}
          groups={[
            {
              id: 'actions',
              rows: actions.map(({ key, label, icon, onPress }) => ({
                id: key,
                label,
                icon,
                onPress: () => {
                  close();
                  // Once the sheet has gone: while it holds the focus, the engine gives it to no page.
                  void Promise.resolve().then(onPress);
                },
              })),
            },
          ]}
          onClose={close}
        />
      ),
    });
  };
}
