import test from 'node:test';
import assert from 'node:assert/strict';
import { allTrue, corsVerdict, epgFacts, g09, secondStreamVerdict } from '../lib/checks.mjs';
import { acaoKind, nextOrigin, PROBE_ORIGIN, NULL_ORIGIN } from '../lib/http.mjs';
import { parseArgs, UsageError } from '../lib/args.mjs';
import { errorClass } from '../probe.mjs';

// ------------------------------------------------------------------ G0-5 / GA-7 verdict

test('secondStreamVerdict: false when refused, true only with a segment, null otherwise', () => {
  const s = (step, status, extra = {}) => ({ step, status, ...extra });
  // refused at the first token, at the segment, or a network error
  for (const steps of [
    [s('second-m3u8', 302), s('second-m3u8:redirect-target-1', 403)],
    [s('second-m3u8', 200), s('second-variant', 200), s('second-segment', 458)],
    [s('second-m3u8', 0, { error: 'ECONNRESET' })],
  ]) {
    const v = secondStreamVerdict({ steps, stop: { at: steps.at(-1).step, reason: 'x' } });
    assert.equal(v.allowed, false);
    assert.equal(v.refused, steps.at(-1));
    assert.equal(v.unknownBecause, null);
  }
  // a segment with bytes
  const ok = secondStreamVerdict({
    steps: [s('second-m3u8', 200), s('second-segment', 200, { bytes: 1 })],
    stop: null,
  });
  assert.deepEqual([ok.allowed, ok.refused, ok.unknownBecause], [true, null, null]);
  // a chain that stopped early without a refusal: unknown, never "allowed"
  for (const [steps, reason] of [
    [[s('second-m3u8', 200)], 'the playlist lists no segment to follow'],
    [[s('second-m3u8', 302)], 'redirect without Location (HTTP 302)'],
    [[s('second-m3u8', 200)], 'the answer is not a playlist'],
    [[s('second-m3u8', 200), s('second-variant', 200)], 'the variant is a master playlist again'],
    [[s('second-m3u8', 200), s('second-segment', 200, { bytes: 0 })], 'no bytes'],
  ]) {
    const v = secondStreamVerdict({ steps, stop: { at: steps.at(-1).step, reason } });
    assert.equal(v.allowed, null, reason);
    assert.equal(v.unknownBecause, reason);
    assert.equal(v.chainStoppedAt, steps.at(-1).step);
  }
});

// ------------------------------------------------------------------ options

test('--account takes a list; --second-stream and --g0-14 need exactly one; --token-age-s is bounded', () => {
  assert.deepEqual(parseArgs(['--account', '3,1,3']).accounts, [1, 3]);
  assert.deepEqual(parseArgs(['--account=2', '--account', '1']).accounts, [1, 2]);
  assert.equal(parseArgs([]).accounts, null);
  for (const bad of [
    ['--account', '0'],
    ['--account', '1,,2'],
    ['--account', '1;2'],
    ['--second-stream', '--account', '1,2'],
    ['--g0-14', '--account', '1,2'],
    ['--token-age-s', '300'], // without --second-stream
    ['--second-stream', '--account', '1', '--token-age-s', '29'],
    ['--second-stream', '--account', '1', '--token-age-s', '901'],
    ['--second-stream', '--account', '1', '--token-age-s', '1e3'],
  ])
    assert.throws(() => parseArgs(bad), UsageError, bad.join(' '));
  assert.equal(
    parseArgs(['--second-stream', '--account', '1', '--token-age-s', '600']).tokenAgeS,
    600,
  );
  assert.equal(parseArgs(['--second-stream', '--account', '1']).tokenAgeS, null);
});

// ------------------------------------------------------------------ G0-4 verdict

const hop = (step, status, acao, extra = {}) => ({ step, status, acao, ...extra });
const redirect = (acao) => hop('live-m3u8', 302, acao);
const playlist = (acao, status = 200) => hop('live-m3u8:redirect-target-1', status, acao);
const segment = (acao, status = 200) => hop('segment', status, acao);

test('corsVerdict: true only when every hop, the 302 included, answered and allows the app', () => {
  assert.deepEqual(corsVerdict([redirect('any'), playlist('any'), segment('any')], true), {
    value: true,
    at: null,
  });
  assert.equal(corsVerdict([redirect('echo'), playlist('echo'), segment('any')], true).value, true);
  assert.equal(corsVerdict([playlist('any'), segment('any', 206)], true).value, true); // no 302
});

test('corsVerdict: a 302 without ACAO fails, even when the target and the segment have it', () => {
  assert.deepEqual(corsVerdict([redirect('none'), playlist('any'), segment('any')], true), {
    value: false,
    at: 'live-m3u8',
  });
});

test('corsVerdict: an ACAO that names another origin is not "present"', () => {
  assert.deepEqual(corsVerdict([redirect('any'), playlist('other'), segment('any')], true), {
    value: false,
    at: 'live-m3u8:redirect-target-1',
  });
  assert.equal(
    corsVerdict([redirect('any'), playlist('any'), segment('other')], true).value,
    false,
  );
});

test('corsVerdict: unknown (null) when a hop is refused or fails, or the chain stops early', () => {
  // the playlist refused: nothing to say about CORS on a playing chain
  assert.deepEqual(corsVerdict([redirect('any'), playlist('none', 403)], false), {
    value: null,
    at: 'live-m3u8:redirect-target-1',
  });
  // a network error
  assert.equal(
    corsVerdict([hop('live-m3u8', 0, undefined, { error: 'timeout' })], false).value,
    null,
  );
  // no segment reached (an empty playlist)
  assert.deepEqual(corsVerdict([redirect('any'), playlist('any')], false), {
    value: null,
    at: 'chain ended early',
  });
  // the segment refused
  assert.equal(
    corsVerdict([redirect('any'), playlist('any'), segment('any', 404)], false).value,
    null,
  );
  // but a hop a browser would already block before the refusal still decides: false
  assert.equal(corsVerdict([redirect('none'), playlist('none', 403)], false).value, false);
});

test('acaoKind compares with the Origin that was sent', () => {
  assert.equal(acaoKind(null), 'none');
  assert.equal(acaoKind(' * '), 'any');
  assert.equal(acaoKind(PROBE_ORIGIN), 'echo');
  assert.equal(acaoKind('http://other.example'), 'other');
  assert.equal(acaoKind('null', NULL_ORIGIN), 'echo');
  assert.equal(acaoKind('null'), 'other');
  assert.equal(acaoKind(PROBE_ORIGIN, NULL_ORIGIN), 'other');
});

test('nextOrigin: a cross-origin redirect makes the Origin "null" for the rest of the chain', () => {
  const a = 'http://provider.example:8080/live/x/y/1.m3u8';
  assert.equal(
    nextOrigin(PROBE_ORIGIN, a, 'http://provider.example:8080/token/1.m3u8'),
    PROBE_ORIGIN,
  );
  assert.equal(nextOrigin(PROBE_ORIGIN, a, 'http://cdn.example/token/1.m3u8'), NULL_ORIGIN);
  assert.equal(nextOrigin(PROBE_ORIGIN, a, 'https://provider.example:8080/t'), NULL_ORIGIN);
  assert.equal(nextOrigin(PROBE_ORIGIN, a, 'http://provider.example:8081/t'), NULL_ORIGIN);
  // once tainted, it stays "null" even when the next hop is same-origin
  assert.equal(
    nextOrigin(NULL_ORIGIN, 'http://cdn.example/a', 'http://cdn.example/b'),
    NULL_ORIGIN,
  );
});

// ------------------------------------------------------------------ G0-6 facts

const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');
const ok = { status: 200, ms: 1, bytes: 1 };

test('epgFacts: works is null when the answer holds no listing', () => {
  assert.equal(epgFacts(ok, { epg_listings: [] }).works, null);
  assert.equal(epgFacts(ok, { epg_listings: [] }).titleIsBase64, null);
  assert.equal(epgFacts(ok, { epg_listings: [{ title: b64('Example') }] }).works, true);
  assert.equal(epgFacts(ok, {}).works, false);
  assert.equal(epgFacts({ status: 404, ms: 1, bytes: 0 }, { epg_listings: [] }).works, false);
  assert.equal(epgFacts({ status: 0, ms: 1, bytes: 0, error: 'timeout' }, undefined).works, false);
});

test('epgFacts: a plain word with a base64 shape ("News") is not base64', () => {
  const plain = epgFacts(ok, { epg_listings: [{ title: 'News' }] });
  assert.equal(plain.titleLooksBase64, true); // the shape alone
  assert.equal(plain.titleIsBase64, false);
  assert.equal(
    epgFacts(ok, { epg_listings: [{ title: 'Example programme' }] }).titleIsBase64,
    false,
  );
  const enc = epgFacts(ok, { epg_listings: [{ title: b64('Example programme é') }] });
  assert.equal(enc.titleIsBase64, true);
  assert.equal(enc.titleDecodesAsUtf8, true);
  // decodes to control characters: not text
  assert.equal(
    epgFacts(ok, { epg_listings: [{ title: b64('\u0001\u0002ab') }] }).titleIsBase64,
    false,
  );
});

// ------------------------------------------------------------------ crash backstop

test('errorClass keeps only the class name, never the message', () => {
  assert.equal(errorClass(new TypeError('failed http://provider.example:8080/x')), 'TypeError');
  assert.equal(errorClass({ name: 'Bad name: http://x' }), 'Badnamehttpx');
  assert.equal(errorClass('http://provider.example'), 'String');
  assert.equal(errorClass(null), 'Error');
});

// ------------------------------------------------------------------ G0-9

/** In-memory lists of one account: kind -> [[id, name], ...] (null = not loaded). */
const memOf = (lists) => ({
  ids: Object.fromEntries(
    Object.entries(lists).map(([k, v]) => [
      k,
      v === null ? null : new Map(v.map(([i, n]) => [String(i), n])),
    ]),
  ),
  catIds: { live: new Set(['1']), vod: new Set(['2']), series: new Set(['3']) },
});
const LIVE = [
  [1, 'L1'],
  [2, 'L2'],
];
const VOD = [
  [10, 'V10'],
  [11, 'V11'],
];
const SERIES = [[20, 'S20']];

test('allTrue: false if any is false, true only if all are true, null otherwise', () => {
  assert.equal(allTrue([true, true]), true);
  assert.equal(allTrue([true, null]), null);
  assert.equal(allTrue([null, false, true]), false);
  assert.equal(allTrue([]), null);
});

test('G0-9 headline: null (unknown) when a list is missing, not false; false only when a pair differs', () => {
  const panels = [{ panel: 'panel-A', accounts: [1, 2, 3] }];
  const ok = new Set([1, 2, 3]);
  // live and VOD identical, series missing for account 2 (5xx, too big, not an array)
  let mem = new Map([
    [1, memOf({ live: LIVE, vod: VOD, series: SERIES })],
    [2, memOf({ live: LIVE, vod: VOD, series: null })],
  ]);
  let g = g09(panels, mem, new Set([1, 2]));
  assert.equal(g.status, 'done');
  assert.equal(g.pairs[0].series, null);
  assert.equal(g.pairs[0].streamIdsIdentical, null);
  assert.equal(g.streamIdsIdentical, null);
  assert.equal(g.idsStableOnCommonIds, null);
  // every pair identical: true
  mem = new Map([
    [1, memOf({ live: LIVE, vod: VOD, series: SERIES })],
    [2, memOf({ live: LIVE, vod: VOD, series: SERIES })],
    [3, memOf({ live: LIVE, vod: VOD, series: SERIES })],
  ]);
  g = g09(panels, mem, ok);
  assert.deepEqual([g.streamIdsIdentical, g.idsStableOnCommonIds], [true, true]);
  assert.match(g.headline, /^streamIdsIdentical is sameCatalogue/);
  // one pair unknown, one pair different: false
  mem.set(2, memOf({ live: LIVE, vod: VOD, series: null }));
  mem.set(3, memOf({ live: LIVE, vod: [[10, 'another film']], series: SERIES }));
  g = g09(panels, mem, ok);
  assert.deepEqual(
    g.pairs.map((p) => p.streamIdsIdentical),
    [null, false],
  );
  assert.equal(g.streamIdsIdentical, false);
  assert.equal(g.idsStableOnCommonIds, false); // id 10 names another item
});

test('G0-9: different packages with stable ids: sameCatalogue false, idsStableOnCommonIds true', () => {
  const mem = new Map([
    [1, memOf({ live: LIVE, vod: VOD, series: SERIES })],
    [2, memOf({ live: [[1, 'L1']], vod: [...VOD, [12, 'V12']], series: [] })],
  ]);
  const g = g09([{ panel: 'panel-A', accounts: [1, 2] }], mem, new Set([1, 2]));
  const [pair] = g.pairs;
  assert.deepEqual([pair.live.sameCatalogue, pair.live.idsStableOnCommonIds], [false, true]);
  // account 2's package has no series: no id is shared only because of that, so the series
  // answer is unknown (null), not false; the headline follows (live and VOD are stable)
  assert.equal(pair.series.common, 0);
  assert.equal(pair.series.idsStableOnCommonIds, null);
  assert.equal(pair.series.sameCatalogue, false);
  assert.equal(g.idsStableOnCommonIds, null);
  assert.equal(g.streamIdsIdentical, false);
  // the same with the empty side swapped
  const swapped = g09(
    [{ panel: 'panel-A', accounts: [1, 2] }],
    new Map([
      [1, memOf({ live: LIVE, vod: VOD, series: [] })],
      [2, memOf({ live: LIVE, vod: VOD, series: SERIES })],
    ]),
    new Set([1, 2]),
  );
  assert.equal(swapped.pairs[0].series.idsStableOnCommonIds, null);
  // both series lists empty: nothing to lose, stable
  mem.set(1, memOf({ live: LIVE, vod: VOD, series: [] }));
  const h = g09([{ panel: 'panel-A', accounts: [1, 2] }], mem, new Set([1, 2]));
  assert.equal(h.pairs[0].series.idsStableOnCommonIds, true);
  assert.equal(h.idsStableOnCommonIds, true);
  assert.equal(h.streamIdsIdentical, false);
  // both lists have ids and none is shared: real evidence, false
  mem.set(1, memOf({ live: LIVE, vod: VOD, series: [[900, 'S900']] }));
  mem.set(2, memOf({ live: LIVE, vod: VOD, series: [[901, 'S901']] }));
  const d = g09([{ panel: 'panel-A', accounts: [1, 2] }], mem, new Set([1, 2]));
  assert.equal(d.pairs[0].series.idsStableOnCommonIds, false);
  assert.equal(d.idsStableOnCommonIds, false);
});

test('G0-9 never pairs an account with another account of the same user name', () => {
  const mem = new Map([
    [1, memOf({ live: LIVE, vod: VOD, series: SERIES })],
    [2, memOf({ live: LIVE, vod: VOD, series: SERIES })],
    [3, memOf({ live: LIVE, vod: VOD, series: SERIES })],
  ]);
  const panels = [{ panel: 'panel-A', accounts: [1, 2, 3] }];
  const users = new Map([
    [1, 'fakeuser1'],
    [2, 'fakeuser1'], // the same user, e.g. a second password line for it
    [3, 'fakeuser3'],
  ]);
  const g = g09(panels, mem, new Set([1, 2, 3]), users);
  assert.deepEqual(
    g.pairs.map((p) => p.accounts),
    [['account-1', 'account-3']],
  );
  assert.deepEqual(g.skippedSameUserName, ['account-2']);
  assert.ok(!JSON.stringify(g).includes('fakeuser'));
  // only one user name left: not run
  const h = g09(panels, mem, new Set([1, 2]), users);
  assert.equal(h.status, 'not run');
  assert.deepEqual(h.skippedSameUserName, ['account-2']);
});
