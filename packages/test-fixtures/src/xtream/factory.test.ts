// The Xtream factory (CORE-04a) reads the fixture panel's own links back to the origin and the
// account that FixtureTransport answers, so a provider CORE-04b creates from a pasted fixture link
// talks to the fixture panel. Placeholders only (AGENTS.md rule 2).
import { xtreamFactory } from '@salon/core/sources/xtream';
import { describe, expect, it } from 'vitest';
import {
  FIXTURE_IDS,
  FIXTURE_ORIGIN,
  FIXTURE_PASSWORD,
  FIXTURE_USERNAME,
  fixtureApiUrl,
  fixtureRequest,
} from './constants.ts';

const ACCOUNT = { username: FIXTURE_USERNAME, password: FIXTURE_PASSWORD };

describe('the Xtream factory on the fixture panel’s links', () => {
  it.each([
    fixtureApiUrl(),
    fixtureRequest({ action: 'get_vod_streams', category_id: FIXTURE_IDS.vodCategory }).url,
    `${FIXTURE_ORIGIN}/get.php?username=${FIXTURE_USERNAME}&password=${FIXTURE_PASSWORD}&type=m3u_plus&output=ts`,
    `${FIXTURE_ORIGIN}/live/${FIXTURE_USERNAME}/${FIXTURE_PASSWORD}/${FIXTURE_IDS.epgChannel}.ts`,
    `${FIXTURE_ORIGIN}/movie/${FIXTURE_USERNAME}/${FIXTURE_PASSWORD}/${FIXTURE_IDS.movie}.mkv`,
  ])('%s pastes back to the fixture origin and account', (link) => {
    const pasted = xtreamFactory.parsePaste?.(link);
    expect(pasted).toStrictEqual({ config: { baseUrl: FIXTURE_ORIGIN }, secrets: ACCOUNT });
    const config = xtreamFactory.parseConfig(pasted?.config);
    if (!config.ok) throw new Error(`refused ${link}`);
    expect(xtreamFactory.sourceKey(config.value)).toBe(`xtream:${FIXTURE_ORIGIN}`);
  });
});
