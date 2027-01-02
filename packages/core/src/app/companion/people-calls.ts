// The actors' calls to the companion (UI-23; US-75; ADR-0024 §9.2): who plays in a title, who somebody
// is, and their photo. When to call them, and what is kept of the answers, is core/app/people's to say.
//
// - None is ever retried here, and each has 12 s: the home server asks the film database at that moment,
//   and gives it 10. What an error means is in the port (`CompanionClient.people`).
// - Nothing here logs or keeps anything: who was looked up is nobody's to read later.
import type { CompanionClient, HttpResponse } from '../../ports/index.ts';
import { CastSchema, parseWith, PersonPhotoSchema, PersonSchema } from '../../schemas/index.ts';
import {
  createAsking,
  FILM_DATABASE_TIMEOUT_MS,
  type AskingDeps,
  type Parse,
  type Question,
} from './asking.ts';

/** Twenty people are 3 KB. */
const FACTS = { timeoutMs: FILM_DATABASE_TIMEOUT_MS, maxBytes: 64 * 1024 } as const;
/** In base64, so a third more than the 500 KB at which the home server refuses one. */
const PHOTO = { timeoutMs: FILM_DATABASE_TIMEOUT_MS, maxBytes: 1024 * 1024 } as const;

/** `CompanionClient.people` (core/ports). */
export type PeopleCalls = CompanionClient['people'];

export function createPeopleCalls(deps: AskingDeps): PeopleCalls {
  const { post, get, ask, read } = createAsking(deps);

  async function askFor<T>(
    question: Question,
    signal: AbortSignal | undefined,
    parse: Parse<T>,
    guards: typeof FACTS | typeof PHOTO = FACTS,
  ): Promise<T> {
    const response: HttpResponse = await ask({ ...question, ...(signal && { signal }) }, guards);
    return read(response, parse);
  }

  return {
    cast: (indexId, request, signal) =>
      askFor(post(`/index/${indexId}/cast`, request, 'people-cast'), signal, (body) =>
        parseWith(CastSchema, body),
      ),
    person: (person, signal) =>
      askFor(get(`/people/${person}`, 'people-person'), signal, (body) =>
        parseWith(PersonSchema, body),
      ),
    photo: (person, size, signal) =>
      askFor(
        get(`/people/${person}/photo?size=${size}`, 'people-photo'),
        signal,
        (body) => parseWith(PersonPhotoSchema, body),
        PHOTO,
      ),
  };
}
