// The next episode's place in the words of the player (05 §7.6): "S2 E5", in French "S2 É5". On the TV it
// is still "S02E05": its words change with its own pull request (UI-18).
import type { Episode } from '@salon/core/domain';
import { useTranslator } from '../../i18n/use-translator.ts';
import { codeOf } from '../series-detail/episodes.ts';
import type { PlayerModel } from './player-model.ts';

export function useEpisodeName(
  model: Pick<PlayerModel, 'uiMode'>,
): (episode: Pick<Episode, 'season' | 'number'>) => string {
  const { t, format } = useTranslator();
  return (episode) =>
    model.uiMode === 'tv'
      ? codeOf(episode)
      : t('player.next.code', format.number(episode.season), format.number(episode.number));
}
