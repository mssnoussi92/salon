import test from 'node:test';
import assert from 'node:assert/strict';
import { Gate, StreamTracker, StreamDisciplineError } from '../lib/http.mjs';
import { startMock } from './mock-xtream.mjs';
import { runOnMock, runFolders, valuesFound } from './helpers.mjs';

// ------------------------------------------------------------------ units

test('Gate: calls made at the same time run one after another, with the pause between them', async () => {
  const gate = new Gate({ spacingMs: 30 });
  const spans = [];
  let active = 0;
  let maxActive = 0;
  const job = (i) =>
    gate.run(async () => {
      active++;
      maxActive = Math.max(maxActive, active);
      const s = performance.now();
      await new Promise((r) => setTimeout(r, 10));
      active--;
      spans.push({ i, s, e: performance.now() });
    });
  await Promise.all([job(0), job(1), job(2), job(3)]);
  assert.equal(maxActive, 1);
  assert.equal(gate.maxActive, 1);
  assert.deepEqual(
    spans.map((x) => x.i),
    [0, 1, 2, 3],
  );
  for (let i = 1; i < spans.length; i++)
    assert.ok(spans[i].s - spans[i - 1].e >= 25, `pause before job ${i}`);
});

test('Gate: a failing call does not block the next one', async () => {
  const gate = new Gate({ spacingMs: 0 });
  await assert.rejects(gate.run(async () => Promise.reject(new Error('x'))));
  assert.equal(await gate.run(async () => 7), 7);
});

test('StreamTracker: a second stream is refused unless the limit is 2', () => {
  const one = new StreamTracker(1);
  const release = one.acquire();
  assert.throws(() => one.acquire(), StreamDisciplineError);
  release();
  release(); // idempotent
  assert.equal(one.open, 0);
  one.acquire()();
  const two = new StreamTracker(2);
  two.acquire();
  two.acquire();
  assert.throws(() => two.acquire(), StreamDisciplineError);
  assert.equal(two.maxOpen, 2);
});

// ------------------------------------------------------------------ against the mock

const ACCOUNTS = [
  { user: 'qa-user-one', pass: 'qa-pass-one' },
  { user: 'qa-user-two', pass: 'qa-pass-two' },
];

function assertSequential(stats) {
  assert.equal(stats.maxActive, 1, 'no request is ever sent in parallel');
  const tl = [...stats.timeline].sort((a, b) => a.start - b.start);
  for (let i = 1; i < tl.length; i++) {
    assert.ok(
      tl[i - 1].end !== null && tl[i - 1].end <= tl[i].start,
      `request ${tl[i - 1].seq} closed before request ${tl[i].seq} started`,
    );
  }
}

test('default run: one request at a time, one stream at a time, every stream closed, nothing leaked', async (t) => {
  const mock = await startMock({ accounts: ACCOUNTS });
  t.after(() => mock.close());
  const r = await runOnMock(t, mock, ACCOUNTS);
  assert.equal(r.code, 0, r.stderr);
  const s = mock.stats;
  assertSequential(s);
  assert.equal(s.maxStreamActive, 1, 'never more than one stream connection');
  assert.equal(s.streamActive, 0, 'no stream left open');
  assert.ok(s.streamRequests >= 4, 'the G0-4 chain ran');
  assert.equal(s.streamsWithoutOrigin, 0, 'every stream request carries an Origin (G0-4)');
  assert.ok(s.rangeRequests >= 1, 'the film request uses Range');
  assert.ok(s.segmentRequests >= 1, 'the G0-4 chain reached a segment');
  assert.equal(s.segmentRangeRequests, 0, 'no Range on a live segment, as hls.js');
  // each kind's full list fetched once per account
  assert.equal(s.byAction.get_vod_streams, ACCOUNTS.length * 2); // full list + the largest category
  // the probe's own view agrees
  const summary = JSON.parse(r.stdout);
  assert.equal(summary.discipline.maxConcurrentRequests, 1);
  assert.equal(summary.discipline.maxOpenStreams, 1);
  assert.equal(summary.discipline.openStreamsAtEnd, 0);
  assert.equal(summary.discipline.retries, 0);
  // checks
  const a1 = summary.accounts[0].checks;
  assert.equal(a1['G0-13'].activeConsPresent, true);
  assert.equal(a1['G0-6'].works, true);
  assert.equal(a1['G0-6'].titleIsBase64, true);
  assert.equal(a1['G0-8'].codecDetailsFilled, 'all');
  assert.equal(a1['G0-4'].corsHeadersPresent, true);
  assert.equal(a1['G0-4'].live.corsOnRedirect, true);
  assert.equal(a1['G0-4'].live.redirectTargetScheme, 'http');
  assert.ok(a1['G0-4'].live.steps.every((x) => x.originSent === 'app')); // same-origin 302
  assert.deepEqual(a1['G0-4'].activeConsBeforeMovie, [0]);
  assert.equal(a1['G0-4'].movie.rangeAnswered206, true);
  assert.deepEqual(summary.overview['G0-6'][0].answer, { works: true, titleIsBase64: true });
  assert.equal(a1['G0-5'].status, 'not run');
  assert.equal(a1['m-11'].vod.largestByItems.categoryId, '101');
  assert.equal(a1['m-11'].vod.largestByItems.items, 120);
  assert.equal(a1['m-11'].vod.largestFetchedByCategoryId.items, 120);
  assert.equal(a1['m-11'].vod.bytesMethod, 'raw item spans');
  // bytes measured from the full list match the category_id response exactly
  assert.equal(
    a1['m-11'].vod.largestByBytes.bytes,
    a1['m-11'].vod.largestFetchedByCategoryId.bytes,
  );
  assert.equal(summary.accounts[1].checks['G0-4'].status, 'not run'); // once per panel
  assert.equal(summary.panelChecks['G0-9'].streamIdsIdentical, true);
  // vod placeholders with a marker: [مترجم], English Sub, [AR-DUB], VOSTFR
  assert.equal(a1['G0-7'].vod.byRuleKind.marker, 4);
  // no value from the file, no host, no URL, no name in anything printed or written
  const [run] = runFolders(r.out);
  const everything =
    r.stdout +
    r.stderr +
    Object.values(run.files)
      .map((f) => f.text)
      .join('');
  const port = String(mock.port);
  assert.deepEqual(
    valuesFound(everything, [
      'qa-user-one',
      'qa-pass-one',
      'qa-user-two',
      'qa-pass-two',
      '127.0.0.1',
      `:${port}`,
      '://',
      'Example',
      'Example message',
      'example.ch',
    ]),
    [],
  );
});

test('CORS off: G0-4 reports the missing headers', async (t) => {
  const mock = await startMock({ accounts: [ACCOUNTS[0]], cors: false });
  t.after(() => mock.close());
  const r = await runOnMock(t, mock, [ACCOUNTS[0]]);
  assert.equal(r.code, 0, r.stderr);
  const g04 = JSON.parse(r.stdout).accounts[0].checks['G0-4'];
  assert.equal(g04.corsHeadersPresent, false);
  assert.equal(g04.live.corsOnRedirect, false);
  assert.equal(g04.live.corsOnSegment, false);
  assert.equal(g04.movie.corsOnTarget, false);
  assertSequential(mock.stats);
});

test('a refused login is requested exactly once, stops that account, and the run is partial (exit 4)', async (t) => {
  const refused = [
    { user: 'refused-auth0', pass: 'x-pass-1', behaviour: 'auth0' },
    { user: 'refused-401', pass: 'x-pass-2', behaviour: '401' },
    { user: 'refused-403', pass: 'x-pass-3', behaviour: '403' },
    { user: 'refused-500', pass: 'x-pass-4', behaviour: '500' },
    { user: 'dropped-conn', pass: 'x-pass-5', behaviour: 'drop' },
    { user: 'html-panel', pass: 'x-pass-6', behaviour: 'html' },
  ];
  const all = [...refused, ACCOUNTS[0]];
  const mock = await startMock({ accounts: all });
  t.after(() => mock.close());
  const r = await runOnMock(t, mock, all);
  assert.equal(r.code, 4, r.stderr);
  for (const a of refused) {
    assert.equal(mock.stats.apiByUser[a.user], 1, `${a.user}: exactly one request`);
    assert.equal(mock.stats.streamByUser[a.user] || 0, 0, `${a.user}: no stream`);
  }
  const summary = JSON.parse(r.stdout);
  assert.deepEqual(
    summary.accounts.map((a) => a.result),
    ['refused', 'refused', 'refused', 'refused', 'unreachable', 'not-xtream', 'ok'],
  );
  assert.equal(summary.accounts[0].checks['m-11'].reason, 'login refused; never retried');
  assert.equal(summary.accounts[1].login.status, 401);
  // the good account still ran, after the refused ones
  assert.equal(summary.accounts[6].checks['G0-4'].status, 'done');
  assertSequential(mock.stats);
});

test('--second-stream: exactly two streams at the peak, the refusal recorded, everything closed', async (t) => {
  const mock = await startMock({
    accounts: [ACCOUNTS[0]],
    busyMs: 250,
    tokenTtlMs: 100,
    refuseStatus: 458,
  });
  t.after(() => mock.close());
  const r = await runOnMock(t, mock, [ACCOUNTS[0]], ['--second-stream', '--account', '1']);
  assert.equal(r.code, 0, r.stderr);
  const s = mock.stats;
  assert.equal(s.maxStreamActive, 2, 'the deliberate second stream');
  assert.equal(s.streamActive, 0);
  assert.equal(s.refusedSecond, 1);
  const c = JSON.parse(r.stdout).accounts[0].checks;
  assert.equal(c['GA-7'].secondStreamRefused, true);
  assert.equal(c['GA-7'].httpStatusSeenByHlsJs, 458);
  assert.equal(c['G0-5'].secondStreamAllowed, false);
  assert.equal(c['G0-5'].activeConsWhileFirstPlays, 1);
  assert.equal(c['G0-5'].firstStreamAfterSecond.gotBytes, true);
  assert.ok(c['G0-5'].slotBusyAfterStop.msUntilZero >= 200, 'busy slot measured');
  assert.equal(c['G0-5'].slotBusyAfterStop.endedBy, 'zero');
  assert.equal(c['G0-5'].tokenReuse.accepted, false); // the mock token expired after 100 ms
  const answer = JSON.parse(r.stdout).overview['G0-5'][0].answer;
  assert.equal(answer.slotFreeConfirmed, true);
  assert.equal(answer.tokenAcceptedAtAge, false);
  assert.equal(answer.secondStreamAllowed, false);
  assert.equal(answer.secondStreamUnknownBecause, null);
  assert.equal(c['GA-7'].refusedAtStep, 'second-m3u8:redirect-target-1');
  assert.equal(c['G0-4'].status, 'not run'); // not part of this mode
  // no full list in this mode
  assert.equal(s.byAction.get_vod_streams || 0, 0);
});

test('--second-stream: with the slot not confirmed free, the token answer is null (unknown)', async (t) => {
  // user_info without active_cons: the busy slot can't be measured, so a refused token
  // request could come from the slot as well as from the token's age
  const acct = { ...ACCOUNTS[0], noActiveCons: true };
  const mock = await startMock({
    accounts: [acct],
    busyMs: 250,
    tokenTtlMs: 100,
    refuseStatus: 458,
  });
  t.after(() => mock.close());
  const r = await runOnMock(t, mock, [acct], ['--second-stream', '--account', '1']);
  assert.equal(r.code, 0, r.stderr);
  const summary = JSON.parse(r.stdout);
  const g05 = summary.accounts[0].checks['G0-5'];
  assert.equal(g05.tokenReuse.slotFreeConfirmed, false);
  assert.equal(typeof g05.tokenReuse.accepted, 'boolean'); // the sample itself is recorded
  const answer = summary.overview['G0-5'][0].answer;
  assert.equal(answer.slotFreeConfirmed, false);
  assert.equal(answer.tokenAcceptedAtAge, null);
  assert.equal(typeof answer.tokenAgeMs, 'number');
});

test('--second-stream needs --account; --g0-14 opens no stream', async (t) => {
  const mock = await startMock({ accounts: [ACCOUNTS[0]] });
  t.after(() => mock.close());
  const bad = await runOnMock(t, mock, [ACCOUNTS[0]], ['--second-stream']);
  assert.equal(bad.code, 2);
  assert.equal(mock.stats.requests, 0);
  const r = await runOnMock(t, mock, [ACCOUNTS[0]], ['--g0-14', '--account', '1']);
  assert.equal(r.code, 0, r.stderr);
  assert.equal(mock.stats.streamRequests, 0);
  const g = JSON.parse(r.stdout).accounts[0].checks['G0-14'];
  assert.equal(g.status, 'done');
  assert.equal(g.activeConsBefore, 0);
  assert.equal(g.countIncreasedDuringCalls, false);
});

test('G0-9: different stream ids on the same panel are reported as not identical', async (t) => {
  const accts = [ACCOUNTS[0], { ...ACCOUNTS[1], idOffset: 7 }];
  const mock = await startMock({ accounts: accts });
  t.after(() => mock.close());
  const r = await runOnMock(t, mock, accts);
  assert.equal(r.code, 0, r.stderr);
  const g = JSON.parse(r.stdout).panelChecks['G0-9'];
  assert.equal(g.status, 'done');
  assert.equal(g.streamIdsIdentical, false);
  assert.ok(g.pairs[0].vod.onlyA > 0);
});

test('an account with an active connection gets no stream test', async (t) => {
  const mock = await startMock({ accounts: [ACCOUNTS[0]] });
  t.after(() => mock.close());
  // Hold the slot busy for the whole run, as if a device were streaming.
  const res = await fetch(`${mock.base}/live/${ACCOUNTS[0].user}/${ACCOUNTS[0].pass}/1001.ts`, {
    redirect: 'manual',
  });
  const ac = new AbortController();
  const held = await fetch(res.headers.get('location'), { signal: ac.signal });
  t.after(() => ac.abort());
  const before = mock.stats.streamRequests;
  const r = await runOnMock(t, mock, [ACCOUNTS[0]]);
  ac.abort();
  await held.body?.cancel().catch(() => {});
  assert.equal(r.code, 0, r.stderr);
  const g04 = JSON.parse(r.stdout).accounts[0].checks['G0-4'];
  assert.equal(g04.status, 'not run');
  assert.match(g04.reason, /active connection/);
  assert.equal(mock.stats.streamRequests, before, 'the probe sent no stream request');
});

// ------------------------------------------------------------------ a later account check refused

const tokenRequests = (stats) => stats.timeline.filter((e) => e.path === 'token').length;

test('--second-stream: a refused busy-slot sample stops the account at once (no more samples, no token request)', async (t) => {
  // user_info: 1 login, 2 while A plays, 3 the first busy-slot sample -> 403
  const acct = { ...ACCOUNTS[0], refuseUserInfoAfter: 2 };
  const mock = await startMock({
    accounts: [acct],
    busyMs: 5_000, // without the stop, sampling would go on for the whole busyMaxMs
    tokenTtlMs: 100,
    refuseStatus: 458,
  });
  t.after(() => mock.close());
  const r = await runOnMock(t, mock, [acct], ['--second-stream', '--account', '1']);
  assert.equal(r.code, 4, r.stderr);
  const s = mock.stats;
  assert.equal(s.loginAttempts[acct.user], 3, 'the refused sample was the last account check');
  assert.equal(tokenRequests(s), 2, 'A and B token requests only; no token-reuse request');
  assert.equal(s.streamActive, 0);
  const rec = JSON.parse(r.stdout).accounts[0];
  assert.equal(rec.result, 'refused');
  assert.equal(rec.stopped.at, 'G0-5 busy-slot sample');
  assert.equal(rec.stopped.call.status, 403);
  const g05 = rec.checks['G0-5'];
  assert.equal(g05.status, 'stopped');
  assert.equal(g05.slotBusyAfterStop.samples, 1);
  assert.equal(g05.slotBusyAfterStop.endedBy, 'account check refused');
  assert.equal(g05.tokenReuse.status, 'not run');
  assert.equal(rec.checks['GA-7'].status, 'done'); // B ran before the refusal
  assert.equal(s.maxStreamActive, 2); // only the deliberate pair
});

test('--second-stream: a refused account check while A plays closes A and never starts B', async (t) => {
  const acct = { ...ACCOUNTS[0], refuseUserInfoAfter: 1 };
  const mock = await startMock({ accounts: [acct], busyMs: 5_000 });
  t.after(() => mock.close());
  const r = await runOnMock(t, mock, [acct], ['--second-stream', '--account', '1']);
  assert.equal(r.code, 4, r.stderr);
  const s = mock.stats;
  assert.equal(s.loginAttempts[acct.user], 2);
  assert.equal(s.streamRequests, 2, 'only stream A: its 302 and its token');
  assert.equal(s.maxStreamActive, 1, 'B never started');
  assert.equal(s.streamActive, 0, 'A was closed');
  const rec = JSON.parse(r.stdout).accounts[0];
  assert.equal(rec.result, 'refused');
  assert.equal(rec.checks['G0-5'].status, 'stopped');
  assert.equal(rec.checks['GA-7'].status, 'not run');
  assert.match(rec.checks['GA-7'].reason, /never retried; the second stream was not started/);
});

test('default run: a refused account check before G0-4 stops the account, sends no stream, exits 4', async (t) => {
  const acct = { ...ACCOUNTS[0], refuseUserInfoAfter: 1 };
  const mock = await startMock({ accounts: [acct] });
  t.after(() => mock.close());
  const r = await runOnMock(t, mock, [acct]);
  assert.equal(r.code, 4, r.stderr);
  assert.equal(mock.stats.loginAttempts[acct.user], 2);
  assert.equal(mock.stats.streamRequests, 0);
  const rec = JSON.parse(r.stdout).accounts[0];
  assert.equal(rec.result, 'refused');
  assert.equal(rec.checks['G0-4'].status, 'not run');
  assert.equal(rec.checks['G0-4'].call.status, 403);
});

test('--g0-14: a refused second account check stops the account (exit 4)', async (t) => {
  const acct = { ...ACCOUNTS[0], refuseUserInfoAfter: 1 };
  const mock = await startMock({ accounts: [acct] });
  t.after(() => mock.close());
  const r = await runOnMock(t, mock, [acct], ['--g0-14', '--account', '1']);
  assert.equal(r.code, 4, r.stderr);
  const rec = JSON.parse(r.stdout).accounts[0];
  assert.equal(rec.result, 'refused');
  assert.equal(rec.checks['G0-14'].status, 'stopped');
  assert.equal(rec.checks['G0-14'].activeConsAfter, null);
});

// ------------------------------------------------------------------ G0-4 verdict on the mock

async function g04On(t, cfg) {
  const mock = await startMock({ accounts: [ACCOUNTS[0]], ...cfg });
  t.after(() => mock.close());
  const r = await runOnMock(t, mock, [ACCOUNTS[0]]);
  assert.equal(r.code, 0, r.stderr);
  const summary = JSON.parse(r.stdout);
  assertSequential(mock.stats);
  assert.equal(mock.stats.maxStreamActive, 1);
  return {
    g04: summary.accounts[0].checks['G0-4'],
    answer: summary.overview['G0-4'][0].answer,
    mock,
  };
}

test('G0-4: a 302 without CORS fails the check although the playlist and the segment have it', async (t) => {
  const { g04, answer } = await g04On(t, { cors: { redirect: false } });
  assert.equal(g04.live.corsOnRedirect, false);
  assert.equal(g04.live.corsOnPlaylist, true);
  assert.equal(g04.live.corsOnSegment, true);
  assert.equal(g04.corsHeadersPresent, false);
  assert.equal(answer.corsHeadersPresent, false);
  assert.equal(answer.corsVerdictAt, 'live-m3u8');
});

test('G0-4: an ACAO naming another origin is not CORS for the app', async (t) => {
  const { g04 } = await g04On(t, { acao: 'http://other.example' });
  assert.ok(g04.live.steps.every((x) => x.acao === 'other'));
  assert.equal(g04.corsHeadersPresent, false);
  assert.equal(g04.movie.corsOnTarget, false);
});

test('G0-4: a refused playlist or a playlist with no segment gives null (unknown), not false', async (t) => {
  const refused = await g04On(t, { playlistStatus: 403 });
  assert.equal(refused.g04.corsHeadersPresent, null);
  assert.equal(refused.g04.corsVerdictAt, 'live-m3u8:redirect-target-1');
  assert.equal(refused.g04.live.corsOnPlaylist, null);
  const empty = await g04On(t, { emptyPlaylist: true });
  assert.equal(empty.g04.corsHeadersPresent, null);
  assert.equal(empty.g04.corsVerdictAt, 'chain ended early');
  assert.equal(empty.g04.live.corsOnPlaylist, true);
  assert.equal(empty.mock.stats.segmentRequests, 0);
});

test('G0-4: the film chain waits for the live session to free the slot, or is skipped', async (t) => {
  // the live session still counts after one re-check: no film request at all
  const busy = await g04On(t, { hlsSessionMs: 60_000 });
  assert.deepEqual(busy.g04.activeConsBeforeMovie, [1, 1]);
  assert.equal(busy.g04.movie.status, 'not run');
  assert.match(busy.g04.movie.reason, /busy slot/);
  assert.equal(busy.mock.stats.movieTargetRequests, 0);
  assert.equal(busy.mock.stats.refusedSecond, 0, 'nothing was refused: nothing was sent');
  assert.equal(busy.answer.movieRangeAnswered206, null);
  // freed before the re-check: the film chain runs
  const freed = await g04On(t, { hlsSessionMs: 150 }); // the re-check waits 300 ms (test timing)
  assert.deepEqual(freed.g04.activeConsBeforeMovie, [1, 0]);
  assert.equal(freed.g04.movie.rangeAnswered206, true);
});

test('G0-4: a master playlist is followed to its variant and a segment', async (t) => {
  const { g04, mock } = await g04On(t, { masterPlaylist: true });
  assert.equal(mock.stats.variantRequests, 1);
  assert.ok(mock.stats.segmentRequests >= 1);
  assert.ok(g04.live.steps.some((s) => s.step === 'variant-playlist'));
  assert.equal(g04.corsHeadersPresent, true);
});

// ------------------------------------------------------------------ G0-5 / GA-7: what B reached

async function secondOn(t, cfg) {
  const mock = await startMock({ accounts: [ACCOUNTS[0]], tokenTtlMs: 100, ...cfg });
  t.after(() => mock.close());
  const r = await runOnMock(t, mock, [ACCOUNTS[0]], ['--second-stream', '--account', '1']);
  const summary = r.code === 0 || r.code === 4 ? JSON.parse(r.stdout) : null;
  assert.equal(mock.stats.streamActive, 0, 'no stream left open');
  assert.ok(mock.stats.maxStreamActive <= 2);
  // A is held open on purpose, so the mock sees two connections at the peak; the requests
  // themselves still go one at a time through the gate
  assert.equal(summary.discipline.maxConcurrentRequests, 1);
  assert.equal(summary.discipline.openStreamsAtEnd, 0);
  return { r, mock, summary, c: summary && summary.accounts[0].checks };
}

test('--second-stream: a master playlist is walked to its variant and a segment; a refused segment is "not allowed"', async (t) => {
  const { r, mock, c, summary } = await secondOn(t, {
    masterPlaylist: true,
    secondRefusedAt: 'segment',
    refuseStatus: 403,
  });
  assert.equal(r.code, 0, r.stderr);
  assert.equal(mock.stats.variantRequests, 1, "B's variant playlist was requested");
  assert.equal(mock.stats.refusedSecond, 1, "B's segment was requested and refused");
  assert.deepEqual(
    c['GA-7'].steps.map((s) => [s.step, s.status]),
    [
      ['second-m3u8', 302],
      ['second-m3u8:redirect-target-1', 200],
      ['second-variant', 200],
      ['second-segment', 403],
    ],
  );
  assert.equal(c['GA-7'].secondStreamRefused, true);
  assert.equal(c['GA-7'].refusedAtStep, 'second-segment');
  assert.equal(c['GA-7'].httpStatusSeenByHlsJs, 403);
  assert.equal(c['G0-5'].secondStreamAllowed, false);
  assert.equal(summary.overview['G0-5'][0].answer.secondStreamAllowed, false);
  assert.equal(summary.overview['GA-7'][0].answer.atStep, 'second-segment');
});

test('--second-stream: B stopping before any segment gives null (unknown) with the step, never "allowed"', async (t) => {
  // playlists are served while A plays, but the media playlist lists no segment
  const { r, mock, c, summary } = await secondOn(t, {
    secondRefusedAt: 'segment',
    emptyPlaylist: true,
  });
  assert.equal(r.code, 0, r.stderr);
  assert.equal(mock.stats.segmentRequests, 0);
  assert.equal(c['G0-5'].secondStreamAllowed, null);
  assert.equal(c['GA-7'].secondStreamRefused, null);
  assert.equal(c['GA-7'].reachedSegmentWithBytes, false);
  assert.equal(c['GA-7'].unknownBecause, 'the playlist lists no segment to follow');
  assert.equal(c['GA-7'].chainStoppedAt, 'second-m3u8:redirect-target-1');
  const a = summary.overview;
  assert.equal(a['G0-5'][0].answer.secondStreamAllowed, null);
  assert.match(a['G0-5'][0].answer.secondStreamUnknownBecause, /no segment.*second-m3u8/);
  assert.equal(a['GA-7'][0].answer.refused, null);
});

test('--second-stream: "allowed" only when B reached a segment with bytes', async (t) => {
  const { r, mock, c } = await secondOn(t, { secondRefusedAt: 'never', masterPlaylist: true });
  assert.equal(r.code, 0, r.stderr);
  assert.equal(mock.stats.maxStreamActive, 2);
  assert.equal(c['G0-5'].secondStreamAllowed, true);
  assert.equal(c['GA-7'].secondStreamRefused, false);
  assert.equal(c['GA-7'].reachedSegmentWithBytes, true);
  const seg = c['GA-7'].steps.at(-1);
  assert.equal(seg.step, 'second-segment');
  assert.ok(seg.bytes > 0 && seg.bytes <= 64 * 1024);
});

test('--second-stream: a reset of stream A is recorded and the run still writes its summary', async (t) => {
  // A sends a little more than the 32 KiB the probe reads first, then stalls; B's first
  // request makes the mock reset A's connection.
  const { r, mock, c } = await secondOn(t, {
    stallAfterBytes: 40 * 1024,
    resetFirstOnSecond: true,
  });
  assert.equal(r.code, 0, r.stderr);
  assert.equal(mock.stats.resets, 1);
  const after = c['G0-5'].firstStreamAfterSecond;
  assert.match(String(after.error), /^[A-Z0-9_]{2,40}$|^network$/, JSON.stringify(after));
  assert.equal(c['GA-7'].status, 'done', 'the GA-7 data gathered so far is kept');
  assert.equal(runFolders(r.out).length, 1);
});

// ------------------------------------------------------------------ 401/403/429 on any API call

test('a 429 on a data call stops the account at once (exit 4); the next account still runs', async (t) => {
  const accts = [
    {
      user: 'qa-user-limited',
      pass: 'qa-pass-limited',
      actionStatus: { get_vod_categories: 429 },
    },
    ACCOUNTS[1],
  ];
  const mock = await startMock({ accounts: accts });
  t.after(() => mock.close());
  const r = await runOnMock(t, mock, accts);
  assert.equal(r.code, 4, r.stderr);
  // login, get_live_categories, get_vod_categories (429): nothing after it
  assert.equal(mock.stats.apiByUser['qa-user-limited'], 3);
  assert.equal(mock.stats.streamByUser['qa-user-limited'] || 0, 0);
  const summary = JSON.parse(r.stdout);
  const rec = summary.accounts[0];
  assert.equal(rec.result, 'refused');
  assert.equal(rec.stopped.at, 'categories get_vod_categories');
  assert.equal(rec.stopped.call.status, 429);
  assert.equal(rec.checks['G0-13'].status, 'done');
  for (const id of ['G0-7', 'm-11', 'G0-6', 'G0-8', 'G0-4']) {
    assert.equal(rec.checks[id].status, 'not run', id);
    assert.match(rec.checks[id].reason, /answered HTTP 429; never retried/, id);
  }
  assert.equal(summary.accounts[1].result, 'ok');
  assert.equal(summary.accounts[1].checks['G0-4'].status, 'done');
  assertSequential(mock.stats);
});

test('a 403 on a later data call (get_short_epg) stops the account before any stream', async (t) => {
  const acct = { ...ACCOUNTS[0], actionStatus: { get_short_epg: 403 } };
  const mock = await startMock({ accounts: [acct] });
  t.after(() => mock.close());
  const r = await runOnMock(t, mock, [acct]);
  assert.equal(r.code, 4, r.stderr);
  assert.equal(mock.stats.byAction.get_short_epg, 1);
  assert.equal(mock.stats.byAction.get_vod_info || 0, 0, 'nothing after the refusal');
  assert.equal(mock.stats.streamRequests, 0);
  const rec = JSON.parse(r.stdout).accounts[0];
  assert.equal(rec.stopped.at, 'G0-6 get_short_epg');
  assert.equal(rec.checks['m-11'].status, 'done', 'what ran before is kept');
  assert.equal(rec.checks['G0-8'].status, 'not run');
});

test('a refused data call stops --g0-14 and --second-stream too (no second user_info, no stream)', async (t) => {
  const acct = { ...ACCOUNTS[0], actionStatus: { get_live_categories: 401 } };
  const mock = await startMock({ accounts: [acct] });
  t.after(() => mock.close());
  const g = await runOnMock(t, mock, [acct], ['--g0-14', '--account', '1']);
  assert.equal(g.code, 4, g.stderr);
  assert.equal(mock.stats.loginAttempts[acct.user], 1, 'no second account check');
  const g14 = JSON.parse(g.stdout).accounts[0].checks['G0-14'];
  assert.equal(g14.status, 'stopped');
  assert.match(g14.reason, /G0-14 get_live_categories answered HTTP 401/);
  const s = await runOnMock(t, mock, [acct], ['--second-stream', '--account', '1']);
  assert.equal(s.code, 4, s.stderr);
  assert.equal(mock.stats.streamRequests, 0);
  const rec = JSON.parse(s.stdout).accounts[0];
  assert.equal(rec.checks['G0-5'].status, 'not run');
  assert.equal(rec.checks['GA-7'].status, 'not run');
});

// ------------------------------------------------------------------ --account list

test('--account 1,3 runs only those accounts; G0-9 compares them', async (t) => {
  const accts = [...ACCOUNTS, { user: 'qa-user-three', pass: 'qa-pass-three' }];
  const mock = await startMock({ accounts: accts });
  t.after(() => mock.close());
  const r = await runOnMock(t, mock, accts, ['--account', '1,3']);
  assert.equal(r.code, 0, r.stderr);
  assert.equal(mock.stats.apiByUser[ACCOUNTS[1].user] || 0, 0, 'account-2 is never contacted');
  const summary = JSON.parse(r.stdout);
  assert.equal(summary.selection, 'account-1,account-3');
  assert.deepEqual(
    summary.accounts.map((a) => a.account),
    ['account-1', 'account-3'],
  );
  assert.deepEqual(summary.panelChecks['G0-9'].pairs[0].accounts, ['account-1', 'account-3']);
});

// ------------------------------------------------------------------ never another account's server

test('round-4 repro: a mistyped server key for account 2 sends its credentials nowhere', async (t) => {
  // Panel B and panel C share the host (127.0.0.1) on different ports. Account 2's server
  // line is mistyped, so the parser sees no server for it: before, it inherited panel B.
  const one = { user: 'qa-user-one', pass: 'qa-pass-one' };
  const two = { user: 'qa-user-two', pass: 'qa-pass-two' };
  const panelB = await startMock({ accounts: [one, two] });
  const panelC = await startMock({ accounts: [two] });
  t.after(() => panelB.close());
  t.after(() => panelC.close());
  for (const key of ['SALON_QA_SERVER_22', 'SALON_QA_SEVRER_2']) {
    const file = [
      `SALON_QA_SERVER_1=${panelB.base}`,
      `SALON_QA_USERNAME_1=${one.user}`,
      `SALON_QA_PASSWORD_1=${one.pass}`,
      `${key}=${panelC.base}`,
      `SALON_QA_USERNAME_2=${two.user}`,
      `SALON_QA_PASSWORD_2=${two.pass}`,
      '',
    ].join('\n');
    // --account 2: refused before any connection
    const only = await runOnMock(t, panelB, [], ['--account', '2'], file);
    assert.equal(only.code, 2, key);
    assert.match(only.stderr, /account-2 is not runnable: no server/, key);
    // the default run: account 1 on panel B, account 2 recorded as not run
    const all = await runOnMock(t, panelB, [], [], file);
    assert.equal(all.code, 4, `${key}: ${all.stderr}`);
    const summary = JSON.parse(all.stdout);
    assert.deepEqual(
      summary.accounts.map((a) => [a.account, a.result]),
      [
        ['account-1', 'ok'],
        ['account-2', 'incomplete'],
      ],
      key,
    );
    assert.deepEqual(summary.accounts[1].notRunBecause, ['no server'], key);
    assert.deepEqual(
      valuesFound(all.stdout + all.stderr + only.stdout + only.stderr, [
        ...Object.values(one),
        ...Object.values(two),
        '127.0.0.1',
        '://',
      ]),
      [],
      key,
    );
  }
  // account 2's credentials never reached either panel; panel C saw no request at all
  assert.equal(panelB.stats.apiByUser[two.user] || 0, 0);
  assert.equal(panelC.stats.requests, 0);
  assert.ok(panelB.stats.loginAttempts[one.user] >= 1);
});
