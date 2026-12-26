// The next episode's place in the words of the player (05 §7.6): "S2 E5", in French "S2 É5".
import type { Episode } from '@salon/core/domain';
import { useTranslator } from '../../i18n/use-translator.ts';

export function useEpisodeName(): (episode: Pick<Episode, 'season' | 'number'>) => string {
  const { t, format } = useTranslator();
  return (episode) =>
    t('player.next.code', format.number(episode.season), format.number(episode.number));
}
