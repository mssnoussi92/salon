// The Node side of FixtureTransport (QA-01b): the hand-written files under `xtream/` and QA-04's
// generated catalogue (FULL_SPEC plus the huge category), for core unit tests in Vitest (Node).
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  FULL_SPEC,
  HUGE_CATEGORY,
  HUGE_CATEGORY_ID,
  createCatalogue,
  toXtreamJson,
  type JsonEscape,
  type SyntheticCatalogue,
} from '../../generate-catalogue/index.ts';
import type { FixtureParams, XtreamAction } from './constants.ts';
import { FixtureTransport, type FixtureStore, type FixtureTransportOptions } from './transport.ts';

/** `packages/test-fixtures/xtream/`. */
export const XTREAM_FIXTURE_DIR = fileURLToPath(new URL('../../xtream/', import.meta.url));

/** A fixture path is `<folder>/<file>`: nothing else is read, so no request can climb out. */
const FIXTURE_PATH = /^[a-z0-9-]+\/[A-Za-z0-9.-]+$/;

/** Every file under `xtream/`, as `folder/file`, sorted. */
export function xtreamFixturePaths(): string[] {
  const paths: string[] = [];
  for (const folder of readdirSync(XTREAM_FIXTURE_DIR, { withFileTypes: true })) {
    if (!folder.isDirectory()) continue;
    for (const file of readdirSync(join(XTREAM_FIXTURE_DIR, folder.name), {
      withFileTypes: true,
    })) {
      if (file.isFile()) paths.push(`${folder.name}/${file.name}`);
    }
  }
  return paths.sort();
}

/** The raw text of `xtream/<path>`; throws when there is no such fixture. */
export function readXtreamFixture(path: string): string {
  if (!FIXTURE_PATH.test(path)) throw new Error(`not a fixture path: ${path}`);
  return readFileSync(join(XTREAM_FIXTURE_DIR, path), 'utf8');
}

export interface NodeFixtureStoreOptions {
  /**
   * Size of the generated huge category (QA-04): 40 MiB by default, above every profile's
   * `maxCategoryBytes` (desktop 32 MB). Building it takes about 3 s once per test file; a test
   * that only needs "above 4 MB" can ask for less.
   */
  readonly hugeMinBytes?: number;
  /** How generated bodies are encoded: plain JSON or PHP's `json_encode` escapes (QA-04). */
  readonly jsonEscape?: JsonEscape;
}

// One catalogue and one huge body per size and encoding, shared by every transport of a test file.
const catalogues = new Map<number, SyntheticCatalogue>();
const hugeBodies = new Map<string, readonly string[]>();

function catalogueFor(hugeMinBytes: number): SyntheticCatalogue {
  let catalogue = catalogues.get(hugeMinBytes);
  if (catalogue === undefined) {
    catalogue = createCatalogue({ ...FULL_SPEC, huge: { minBytes: hugeMinBytes } });
    catalogues.set(hugeMinBytes, catalogue);
  }
  return catalogue;
}

/** A JSON value as body pieces: one per list item, so the byte guard can stop early. */
function toPieces(value: unknown, escape: JsonEscape): readonly string[] {
  if (!Array.isArray(value)) return [toXtreamJson(value, escape)];
  if (value.length === 0) return ['[]'];
  const pieces = value.map((item, i) => `${i === 0 ? '[' : ','}${toXtreamJson(item, escape)}`);
  pieces.push(']');
  return pieces;
}

export function nodeFixtureStore(options: NodeFixtureStoreOptions = {}): FixtureStore {
  const hugeMinBytes = options.hugeMinBytes ?? HUGE_CATEGORY.minBytes;
  const escape = options.jsonEscape ?? 'none';
  const files = new Map<string, string | undefined>();
  const huge = (): readonly string[] => {
    const key = `${hugeMinBytes}:${escape}`;
    let body = hugeBodies.get(key);
    if (body === undefined) {
      const films = catalogueFor(hugeMinBytes).respond('get_vod_streams', {
        category_id: HUGE_CATEGORY_ID,
      });
      body = toPieces(films, escape);
      hugeBodies.set(key, body);
    }
    return body;
  };
  return {
    file(path: string): string | undefined {
      if (!files.has(path)) {
        let text: string | undefined;
        try {
          text = readXtreamFixture(path);
        } catch {
          text = undefined;
        }
        files.set(path, text);
      }
      return files.get(path);
    },
    generated(action: XtreamAction, params: FixtureParams): readonly string[] | undefined {
      if (action === 'get_vod_streams' && params['category_id'] === HUGE_CATEGORY_ID) return huge();
      const value = catalogueFor(hugeMinBytes).respond(action, params);
      return value === undefined ? undefined : toPieces(value, escape);
    },
    huge,
  };
}

/**
 * The fixture panel at `http://provider.example:8080` with the account `USER` / `PASS`: every
 * action answers from `xtream/`, and categories, films and series the files don't have come from
 * QA-04's catalogue (the 2,000-channel category `3`, the 5,000-film `1002`, the huge `1999`).
 */
export function createFixtureTransport(
  options: FixtureTransportOptions & NodeFixtureStoreOptions = {},
): FixtureTransport {
  return new FixtureTransport(nodeFixtureStore(options), options);
}
