#!/usr/bin/env node
// GZ-03 provider probe (docs/07 §3.1 row 8; PRD §9.1; ADR-0004 §7). Plain Node 26 ESM,
// no dependencies, not part of the workspace build. See README.md.
//
// Every text this script prints or writes passes the leak guard first (lib/leak-guard.mjs).

import { readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { HELP, parseArgs, UsageError } from './lib/args.mjs';
import { parseAccountFile, checkFileReport } from './lib/account-file.mjs';
import { makeGuard, LeakError } from './lib/leak-guard.mjs';
import { createNet, LIMITS, TEST_TIMING } from './lib/http.mjs';
import {
  defaultRun,
  g014Run,
  secondStreamRun,
  g09,
  newMem,
  KINDS,
  STOP_STATUSES,
} from './lib/checks.mjs';
import { writeRun } from './lib/output.mjs';

export const VERSION = '1.0.0';
export const EXIT = Object.freeze({ done: 0, internal: 1, badInput: 2, leak: 3, partial: 4 });

const CHECK_IDS = ['G0-13', 'G0-7', 'm-11', 'G0-6', 'G0-8', 'G0-4', 'G0-5', 'GA-7', 'G0-14'];

const isLoopback = (h) =>
  h === 'localhost' || h === '[::1]' || h === '::1' || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h);

function reasonFor(id, mode) {
  if (mode === 'default') {
    if (id === 'G0-5' || id === 'GA-7')
      return 'needs --second-stream --account N, in a window when no device streams';
    if (id === 'G0-14')
      return 'needs --g0-14 --account N while a device plays on that account (GZ-05)';
  }
  return `not part of this run (--${mode})`;
}

const ANSWER = {
  'G0-13': (c) => ({ activeConsPresent: c.activeConsPresent }),
  'G0-7': (c) =>
    Object.fromEntries(
      KINDS.map((k) => [
        k,
        c[k]
          ? {
              categories: c[k].categories,
              notSure: c[k].notSure,
              shownWithAllFourOn: c[k].shownWithAllFourOn,
            }
          : null,
      ]),
    ),
  'm-11': (c) =>
    Object.fromEntries(
      KINDS.map((k) => [
        k,
        c[k] && c[k].measured
          ? {
              items: c[k].items,
              totalBytes: c[k].totalBytes,
              largestByItems: c[k].largestByItems,
              largestByBytes: c[k].largestByBytes,
            }
          : null,
      ]),
    ),
  'G0-6': (c) => ({ works: c.works, titleIsBase64: c.titleIsBase64 }),
  'G0-8': (c) => ({ codecDetailsFilled: c.codecDetailsFilled }),
  'G0-4': (c) => {
    const movie = c.movie && c.movie.status !== 'not run' ? c.movie : null;
    return {
      corsHeadersPresent: c.corsHeadersPresent,
      corsVerdictAt: c.corsVerdictAt,
      redirectTargetScheme:
        (c.live && c.live.redirectTargetScheme) || (movie && movie.redirectTargetScheme) || null,
      movieRangeAnswered206: movie ? movie.rangeAnswered206 : null,
    };
  },
  'G0-5': (c) => {
    const token = c.tokenReuse && c.tokenReuse.status !== 'not run' ? c.tokenReuse : null;
    // the slot was seen free (active_cons 0) before the token sample
    const slotFreeConfirmed = c.slotBusyAfterStop ? c.slotBusyAfterStop.msUntilZero !== null : null;
    return {
      // true only when B reached a segment with bytes; null (unknown) with the reason
      secondStreamAllowed: c.secondStreamAllowed === undefined ? null : c.secondStreamAllowed,
      secondStreamUnknownBecause: c.secondStreamUnknownBecause || null,
      slotBusyMs: c.slotBusyAfterStop ? c.slotBusyAfterStop.msUntilZero : null,
      slotFreeConfirmed,
      // one sample at tokenAgeMs (default 300 s), not a lifetime; null when the slot was not
      // confirmed free first (a refusal could then come from the busy slot, not the token)
      tokenAcceptedAtAge: token && slotFreeConfirmed === true ? token.accepted : null,
      tokenAgeMs: token ? token.ageMs : null,
    };
  },
  'GA-7': (c) => ({
    refused: c.secondStreamRefused,
    httpStatusSeenByHlsJs: c.httpStatusSeenByHlsJs,
    atStep: c.refusedAtStep,
    unknownBecause: c.unknownBecause || null,
    chainStoppedAt: c.chainStoppedAt || null,
  }),
  'G0-14': (c) => ({
    countIncreasedDuringCalls: c.countIncreasedDuringCalls,
    deviceStreamSeenAtStart: c.deviceStreamSeenAtStart,
  }),
};

function overview(records, g09Result) {
  const out = {};
  for (const id of CHECK_IDS) {
    out[id] = records.map((r) => {
      const c = r.checks[id];
      return c.status === 'done'
        ? { account: r.account, status: 'done', answer: ANSWER[id](c) }
        : { account: r.account, status: c.status, reason: c.reason || null };
    });
  }
  out['G0-9'] =
    g09Result.status === 'done'
      ? {
          status: 'done',
          headline: g09Result.headline,
          streamIdsIdentical: g09Result.streamIdsIdentical,
          idsStableOnCommonIds: g09Result.idsStableOnCommonIds,
        }
      : g09Result;
  return out;
}

/**
 * @param {string[]} argv
 * @param {{out:(t:string)=>void, err:(t:string)=>void, home?:string, now?:()=>number}} io
 * @returns {Promise<number>} exit code
 */
export async function main(argv, io) {
  let guard = makeGuard([]);
  const say = (t) => io.err(guard(t) + '\n');
  const home = io.home || homedir();
  try {
    let o;
    try {
      o = parseArgs(argv);
    } catch (e) {
      if (e instanceof UsageError) {
        say(`provider-probe: ${e.message}`);
        return EXIT.badInput;
      }
      throw e;
    }
    if (o.help) {
      io.out(guard(HELP));
      return EXIT.done;
    }

    const file = o.accountFile || join(home, '.config', 'salon', 'qa-account.env');
    let text;
    let st;
    try {
      st = statSync(file);
      if (!st.isFile()) throw new Error('not a file');
      text = readFileSync(file, 'utf8');
    } catch {
      say(
        'provider-probe: cannot read the account file (missing, unreadable or not a file); see --account-file',
      );
      return EXIT.badInput;
    }
    const parsed = parseAccountFile(text);
    text = null;
    guard = makeGuard(parsed.secrets);

    if (o.checkFile) {
      const report = checkFileReport(parsed, st.mode);
      io.out(guard(JSON.stringify(report, null, 2) + '\n'));
      return report.completeAccounts > 0 ? EXIT.done : EXIT.badInput;
    }

    const accounts = parsed.accounts;
    if (!accounts.some((a) => a.complete)) {
      say(
        'provider-probe: no complete account in the file (run --check-file to see its structure)',
      );
      return EXIT.badInput;
    }
    let selected = accounts;
    if (o.accounts !== null) {
      selected = [];
      for (const n of o.accounts) {
        const a = accounts.find((x) => x.n === n);
        if (!a) {
          say(`provider-probe: no account-${n}; the file has ${accounts.length} account(s)`);
          return EXIT.badInput;
        }
        if (!a.complete) {
          say(
            `provider-probe: account-${n} is not runnable: ${a.notRunBecause.join(', ')} (run --check-file)`,
          );
          return EXIT.badInput;
        }
        selected.push(a);
      }
    }
    if (
      o.testTiming &&
      !selected.filter((a) => a.complete).every((a) => isLoopback(a.secret.parsed.host))
    ) {
      say('provider-probe: --test-timing is only for loopback test servers');
      return EXIT.badInput;
    }

    const mode = o.secondStream ? 'second-stream' : o.g014 ? 'g0-14' : 'default';
    const timing = {
      ...LIMITS.secondStream,
      spacingMs: LIMITS.spacingMs,
      slotRecheckMs: LIMITS.slotRecheckMs,
      ...(o.testTiming ? TEST_TIMING : {}),
      ...(o.tokenAgeS !== null ? { tokenAgeMs: o.tokenAgeS * 1000 } : {}),
    };
    const now = io.now || Date.now;
    const net = createNet({
      spacingMs: timing.spacingMs,
      maxStreams: mode === 'second-stream' ? 2 : 1,
      clock: now,
    });
    const ctx = {
      net,
      timing,
      now,
      sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
      progress: (line) => say(line),
      panelDone: new Map(),
      panelBy: new Map(),
    };

    const startedAt = new Date(now());
    say(
      `provider-probe: ${mode} run on ${selected.length} account(s), one request at a time, ${timing.spacingMs} ms apart`,
    );
    const records = [];
    const memBy = new Map();
    const okAccounts = new Set();
    const perCategory = {};
    for (const a of selected) {
      let rec;
      if (!a.complete) {
        rec = {
          account: a.label,
          panel: a.panel,
          result: 'incomplete',
          notRunBecause: a.notRunBecause,
          checks: {},
        };
        for (const id of CHECK_IDS)
          rec.checks[id] = {
            status: 'not run',
            reason: 'the file does not let this account run (see notRunBecause)',
          };
      } else if (mode === 'second-stream') {
        rec = await secondStreamRun(ctx, a);
      } else if (mode === 'g0-14') {
        rec = await g014Run(ctx, a);
      } else {
        const mem = newMem();
        const per = {};
        rec = await defaultRun(ctx, a, mem, per);
        memBy.set(a.n, mem);
        if (Object.keys(per).length) perCategory[a.label] = per;
      }
      for (const id of CHECK_IDS)
        if (!rec.checks[id]) rec.checks[id] = { status: 'not run', reason: reasonFor(id, mode) };
      rec.checks = Object.fromEntries(CHECK_IDS.map((id) => [id, rec.checks[id]]));
      if (rec.result === 'ok') okAccounts.add(a.n);
      records.push(rec);
    }
    const g09Result =
      mode === 'default'
        ? g09(parsed.panels, memBy, okAccounts, new Map(selected.map((a) => [a.n, a.secret.user])))
        : { status: 'not run', reason: reasonFor('G0-9', mode) };
    memBy.clear();

    const exitCode = records.every((r) => r.result === 'ok') ? EXIT.done : EXIT.partial;
    const summary = {
      schema: 'salon-provider-probe/1',
      tool: `provider-probe ${VERSION}`,
      mode,
      startedAt: startedAt.toISOString(),
      finishedAt: new Date(now()).toISOString(),
      selection: o.accounts !== null ? o.accounts.map((n) => `account-${n}`).join(',') : 'all',
      accountsInFile: accounts.length,
      limits: {
        spacingMs: timing.spacingMs,
        testTiming: o.testTiming,
        timeoutsMs: LIMITS.timeouts,
        streamReadBytesMax: LIMITS.bytes.stream,
        maxOpenStreams: net.streams.max,
        retries: 'none',
        stopsAccountOnApiStatus: [...STOP_STATUSES],
        ...(mode === 'second-stream' ? { tokenSampleAgeMs: timing.tokenAgeMs } : {}),
      },
      panels: parsed.panels.map((p) => ({
        panel: p.panel,
        accounts: p.accounts.map((n) => `account-${n}`),
      })),
      overview: overview(records, g09Result),
      accounts: records,
      panelChecks: { 'G0-9': g09Result },
      discipline: {
        requests: net.gate.count,
        maxConcurrentRequests: net.gate.maxActive,
        streamRequests: net.stats.stream,
        maxOpenStreams: net.streams.maxOpen,
        openStreamsAtEnd: net.streams.open,
        redirectsFollowedByHand: net.stats.redirectsFollowed,
        retries: net.stats.retries,
      },
      notes: [
        'Hosts seen on stream chains are labelled panel, host-1, host-2 in order of first sight.',
        'G0-14 device side and the GA-7 <video> error code come from the device probe (GZ-05).',
      ],
      exitCode,
    };

    // Guard both texts before anything is written or printed.
    const summaryText = guard(JSON.stringify(summary, null, 2) + '\n');
    const categoriesText = guard(
      JSON.stringify(
        {
          schema: 'salon-provider-probe-categories/1',
          note: 'items and bytes per category_id, from one unfiltered list per kind and account (m-11)',
          accounts: perCategory,
        },
        null,
        2,
      ) + '\n',
    );
    const outBase = o.outDir || join(home, '.cache', 'salon', 'provider-probe');
    const { name } = writeRun(outBase, startedAt, {
      'summary.json': summaryText,
      'categories.json': categoriesText,
    });
    io.out(summaryText);
    say(
      `provider-probe: written to ${o.outDir ? '<out-dir>' : '~/.cache/salon/provider-probe'}/${name}/ (exit ${exitCode})`,
    );
    return exitCode;
  } catch (e) {
    if (e instanceof LeakError) {
      io.err(e.message + '\n');
      return EXIT.leak;
    }
    io.err(`provider-probe: internal error (${errorClass(e)}); nothing was written\n`);
    return EXIT.internal;
  }
}

/** Only the error's class name: a message could hold a URL or a value. */
export function errorClass(e) {
  const name =
    e && typeof e.name === 'string'
      ? e.name.replace(/[^A-Za-z]/g, '').slice(0, 40)
      : e && e.constructor && typeof e.constructor.name === 'string'
        ? e.constructor.name.replace(/[^A-Za-z]/g, '').slice(0, 40)
        : '';
  return name || 'Error';
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // Backstop: an async path that escapes main() prints only the error class, never its
  // message or stack (they could hold a URL), and the process stops with exit 1.
  const crash = (e) => {
    process.stderr.write(`provider-probe: internal error (${errorClass(e)}); stopped\n`);
    process.exit(EXIT.internal);
  };
  process.on('uncaughtException', crash);
  process.on('unhandledRejection', crash);
  const code = await main(process.argv.slice(2), {
    out: (t) => process.stdout.write(t),
    err: (t) => process.stderr.write(t),
  });
  await new Promise((r) => process.stdout.write('', r));
  await new Promise((r) => process.stderr.write('', r));
  process.exit(code);
}
