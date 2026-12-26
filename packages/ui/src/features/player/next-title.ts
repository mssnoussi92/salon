// "Next: S2 E5 · ‹title›" (05 §4.11.2), in French "S2 É5": on the episode's card and at an episode's end.
import { useTranslator } from '../../i18n/use-translator.ts';
import { useStore } from '../../shell/use-store.ts';
import { codeOf } from '../series-detail/episodes.ts';
import type { PlayerModel } from './player-model.ts';

/** Null without a next episode. One without a title goes by its code alone. */
export function useNextTitle(model: PlayerModel): string | null {
  const { t, format } = useTranslator();
  const next = useStore(model.next);
  if (next === null) return null;
  const { episode, ctx } = next;
  const { name } = ctx.item;
  return t(
    'player.next.title',
    t('player.next.code', format.number(episode.season), format.number(episode.number)),
    name === codeOf(episode) ? '' : name,
  );
}
