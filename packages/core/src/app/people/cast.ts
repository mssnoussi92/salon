// Who plays in a title (US-75; 05 §4.9.1; ADR-0024 §9.2): the first of its copies whose account can tell.
import { toAppError, type SmartKind } from '../../domain/index.ts';
import { offerOf, refusalOf, type Asking } from './asking.ts';
import type { CastState, CopyOfTitle, PeopleDeps, Untold } from './types.ts';

const untold = (why: Untold): CastState => ({ s: 'untold', why });

/**
 * Never rejects, but on `signal`. An index that isn't there, or isn't sorted yet, can't tell: the next
 * copy's account may. "Nobody" is an answer, and so is a silent film database: no other account is asked.
 */
export async function askCast(
  deps: Pick<PeopleDeps, 'indexes' | 'capabilities' | 'askCapabilities' | 'people' | 'log'> & {
    readonly asking: Asking;
  },
  kind: SmartKind,
  copies: readonly CopyOfTitle[],
  signal: AbortSignal,
): Promise<CastState> {
  if (deps.capabilities.get() === null) await deps.askCapabilities().catch(() => undefined);
  const offer = offerOf(deps);
  if (offer !== 'people') return untold(offer);
  let why: Untold = 'no-index';
  for (const { accountId, item } of copies) {
    const ref = deps.indexes.refOf(accountId);
    if (ref === null) continue;
    try {
      const { people, isSorted } = await deps.asking.now(
        () => deps.people.cast(ref.indexId, { kind, itemId: item.id }, signal),
        signal,
      );
      if (isSorted !== false) return people.length > 0 ? { s: 'ready', people } : { s: 'none' };
      why = 'unsorted';
    } catch (caught) {
      if (signal.aborted) throw caught;
      const refusal = refusalOf(caught);
      if (refusal === 'gone') continue;
      deps.log.info('people: nobody says who plays', { code: toAppError(caught, 'search').code });
      return untold(refusal === 'film-database-silent' ? refusal : 'home-server-silent');
    }
  }
  return untold(why);
}
