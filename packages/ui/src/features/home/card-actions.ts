// What a card of "Continue" offers besides going on (UI-14, US-34b; 05 §4.5, §6.3): the same actions on every
// device. The phone, the Fold and the laptop open them from the card's ⋯ (page-card.tsx), the TV by holding OK
// (tv-card-sheet.tsx).
import { useTranslator } from '../../i18n/use-translator.ts';
import type { ActionMenuSpec } from '../movie-detail/more-menu.tsx';
import { clockOf } from '../player/time.ts';
import type { HomeModel } from './home-model.ts';
import { isNext, seriesIdOf } from './rows.ts';
import type { ContinueItem } from './types.ts';

/** The focus ID of what shows them, and the prefix of its actions'. */
export const CARD_MENU = 'home-continue';

type Actions = ActionMenuSpec['actions'];

/** Resume, From the start, See the series (an episode's), Remove from Continue; a next episode: Play, its series. */
export function useCardActions(model: HomeModel): (item: ContinueItem) => Actions {
  const { t } = useTranslator();
  return (item) => {
    const series: Actions =
      seriesIdOf(item) === undefined
        ? []
        : [
            {
              key: 'series',
              label: t('home.card.series'),
              icon: 'series',
              onPress: () => model.openSeries(item),
            },
          ];
    if (isNext(item)) {
      return [
        {
          key: 'play',
          label: t('movie.play'),
          icon: 'play',
          onPress: () => model.playNext(item),
        },
        ...series,
      ];
    }
    return [
      {
        key: 'resume',
        label: t('movie.resume', clockOf(item.positionSec)),
        icon: 'play',
        onPress: () => model.resume(item),
      },
      {
        key: 'startover',
        label: t('home.card.startover'),
        icon: 'refresh',
        onPress: () => model.startOver(item),
      },
      ...series,
      {
        key: 'remove',
        label: t('home.card.remove'),
        icon: 'close',
        onPress: () => void model.remove(item),
      },
    ];
  };
}
