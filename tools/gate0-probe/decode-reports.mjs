#!/usr/bin/env node
// Reassembles G0a probe reports from Caddy JSON access-log lines (no dependencies).
//
//   node tools/gate0-probe/decode-reports.mjs [--out <dir>] [--dry-run] <probe-report.log> [more logs …]
//
// Reads probe-report.log files (rotated .gz files too), keeps only GET /probe/r beacons
// (dev, run, seq, of, d), skips the step-7 self-test (dev=salon-selftest), joins the parts of each
// dev+run, decodes base64url → UTF-8 → JSON, validates it, masks anything that looks like a URL,
// a tailnet name or a credential (defence in depth: the page already redacts), and writes
// <out>/<dev>-<run>.json. Default <out>: docs/09-gate0-results/raw. Prints a summary per device.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const SCHEMA = 'salon-probe/1';
const DEV_RE = /^[a-z0-9-]{1,32}$/;
const RUN_RE = /^[A-Za-z0-9-]{1,48}$/;
const D_RE = /^[A-Za-z0-9_-]{1,1500}$/;
const MAX_PARTS = 400;
const SKIP_DEVS = new Set(['salon-selftest']);

function usage(code) {
  console.log('Usage: node tools/gate0-probe/decode-reports.mjs [--out <dir>] [--dry-run] <probe-report.log> […]');
  process.exit(code);
}

function parseArgs(argv) {
  const o = { files: [], out: join(repo, 'docs', '09-gate0-results', 'raw'), dryRun: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--out') o.out = resolve(argv[++i] ?? usage(2));
    else if (a === '--dry-run') o.dryRun = true;
    else if (a === '-h' || a === '--help') usage(0);
    else if (a.startsWith('--')) usage(2);
    else o.files.push(a);
  }
  if (!o.files.length) usage(2);
  return o;
}

function readLines(file) {
  let buf = readFileSync(file);
  if (buf[0] === 0x1f && buf[1] === 0x8b) buf = gunzipSync(buf); // Caddy gzips rolled logs
  return buf.toString('utf8').split('\n');
}

// Masks secrets that should never be there. Counts what it changed.
function sanitize(value, counter) {
  if (typeof value === 'string') {
    let s = value;
    s = s.replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s"'<>()]+/gi, () => (counter.n++, '<url>'));
    s = s.replace(/\b[a-z0-9-]+(\.[a-z0-9-]+)*\.ts\.net\b/gi, () => (counter.n++, '<tailnet-name>'));
    s = s.replace(/\b(username|password)=[^&\s"]*/gi, (_, k) => (counter.n++, `${k}=<redacted>`));
    s = s.replace(/\/(live|movie|series)\/(?!<user>)[^/\s]+\/[^/\s]+\//gi, (_, k) => (counter.n++, `/${k}/<user>/<pass>/`));
    return s;
  }
  if (Array.isArray(value)) return value.map((v) => sanitize(v, counter));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = sanitize(v, counter);
    return out;
  }
  return value;
}

function collect(files) {
  const groups = new Map();
  const stats = { lines: 0, badJson: 0, beacons: 0, selftest: 0, invalid: [] };
  for (const file of files) {
    for (const line of readLines(file)) {
      if (!line.trim()) continue;
      stats.lines++;
      let obj;
      try { obj = JSON.parse(line); } catch { stats.badJson++; continue; }
      const uri = obj?.request?.uri ?? obj?.uri;
      if (typeof uri !== 'string') continue;
      const q = uri.indexOf('?');
      if ((q < 0 ? uri : uri.slice(0, q)) !== '/probe/r') continue;
      stats.beacons++;
      const p = new URLSearchParams(uri.slice(q + 1));
      const dev = p.get('dev') ?? '', run = p.get('run') ?? '', d = p.get('d') ?? '';
      const seq = Number(p.get('seq')), of = Number(p.get('of'));
      if (SKIP_DEVS.has(dev)) { stats.selftest++; continue; }
      const bad = !DEV_RE.test(dev) ? 'dev' : !RUN_RE.test(run) ? 'run' : !Number.isInteger(of) || of < 1 || of > MAX_PARTS ? 'of'
        : !Number.isInteger(seq) || seq < 1 || seq > of ? 'seq' : !D_RE.test(d) ? 'd' : null;
      if (bad) { stats.invalid.push(`${file}: bad ${bad} (dev=${DEV_RE.test(dev) ? dev : '?'})`); continue; }
      const key = `${dev}\u0000${run}`;
      const ts = typeof obj.ts === 'number' ? obj.ts : null;
      let g = groups.get(key);
      if (!g) { g = { dev, run, of, parts: new Map(), first: ts, last: ts, conflicts: 0, ofMismatch: false }; groups.set(key, g); }
      if (g.of !== of) g.ofMismatch = true;
      if (g.parts.has(seq) && g.parts.get(seq) !== d) g.conflicts++;
      g.parts.set(seq, d);
      if (ts !== null) { g.first = Math.min(g.first ?? ts, ts); g.last = Math.max(g.last ?? ts, ts); }
    }
  }
  return { groups, stats };
}

function decodeGroup(g) {
  const missing = [];
  for (let i = 1; i <= g.of; i++) if (!g.parts.has(i)) missing.push(i);
  if (g.ofMismatch) return { error: 'the parts disagree on the total (of)' };
  if (missing.length) return { error: `incomplete: ${g.of - missing.length} of ${g.of} parts (missing ${missing.slice(0, 10).join(', ')}${missing.length > 10 ? ', …' : ''})` };
  const b64 = Array.from({ length: g.of }, (_, i) => g.parts.get(i + 1)).join('');
  let report;
  try { report = JSON.parse(Buffer.from(b64, 'base64url').toString('utf8')); } catch (e) { return { error: `cannot decode: ${e.message}` }; }
  if (report?.schema !== SCHEMA) return { error: `unknown schema ${JSON.stringify(report?.schema)}` };
  if (report.dev !== g.dev) return { error: `dev mismatch (${report.dev} vs ${g.dev})` };
  if (`${report.runId}-s${report.sendNo}` !== g.run) return { error: `run mismatch (${report.runId}-s${report.sendNo} vs ${g.run})` };
  const counter = { n: 0 };
  return { report: sanitize(report, counter), masked: counter.n };
}

// ---------------------------------------------------------------- summary helpers
const shown = (f) => (relative(process.cwd(), f).startsWith('..') ? f : relative(process.cwd(), f));
const yn = (v) => (v === true ? 'yes' : v === false ? 'no' : v ?? '-');
function engine(f = {}) {
  const e = f.engine ?? {};
  return [e.chrome && `Chrome ${e.chrome}`, e.webosHint && `(${e.webosHint}?)`, e.safari && `Safari ${e.safari}`, e.firefox && `Firefox ${e.firefox}`,
    e.android && `Android ${e.android}${e.androidWebView ? ' WebView' : ''}`, e.ios && `iOS ${e.ios}`].filter(Boolean).join(' ') || '?';
}
function backLine(r) {
  const s = (r.keys ?? []).map((k) => k.summary).filter(Boolean);
  const keyBack = s.some((x) => x.backKeydown) || (r.back?.keydowns ?? []).length > 0;
  return `Back as key: ${yn(keyBack)} · popstate: ${r.back?.popstates ?? 0} · trap pushes: ${r.back?.trapPushes ?? 0} · distinct keys: ${s.reduce((n, x) => n + x.distinct.length, 0)}`;
}
function storageLine(r) {
  const st = r.storage ?? {};
  const idb = st.idb ? (st.idb.ok ? (st.idb.prev ? 'kept' : 'none (first visit?)') : `error ${st.idb.error}`) : '?';
  const q = st.quota ? ` · quota test ${st.quota.storedMB} MB${st.quota.error ? ` (${st.quota.error})` : ''}` : '';
  return `previous marker: IndexedDB ${idb}, localStorage ${st.ls?.prev ? 'kept' : 'none'} · visits ${st.history?.length ?? 1}${q}`;
}
function listsLine(r) {
  const L = r.lists ?? {}, w = r.worker;
  if (L.parseMs === undefined && !L.render) return '-';
  return `5,000 parse ${L.parseMs ?? '-'} ms · worker ${w ? (w.ok ? `${w.parseMs} ms, IDB ${w.idb?.ok ? 'ok' : 'FAIL'}` : `FAIL ${w.error}`) : '-'}` +
    ` · 2,000 rows ${L.render?.paintMs ?? '-'} ms, moves avg ${L.render?.moveAvgMs ?? '-'} / p95 ${L.render?.moveP95Ms ?? '-'} ms` +
    ` · scroll ${r.answers?.['lists.scroll'] ?? '-'}${L.previousVisitEndedInList ? ' · PREVIOUS VISIT ENDED IN THE LIST' : ''}`;
}
function playLine(r) {
  const last = new Map();
  for (const p of r.playback ?? []) if (p.leg !== 'a') last.set(p.test, p);
  return [...last.values()].map((p) => {
    const extra = [p.firstFrameMs && `${(p.firstFrameMs / 1000).toFixed(1)}s`, p.answers?.subtitles && `subs ${p.answers.subtitles}`,
      p.error && p.error.slice(0, 40), p.during && `active_cons ${p.during.activeCons}, kept ${yn(p.during.kept)}`].filter(Boolean).join(', ');
    return `${p.test}:${p.result ?? '?'}${extra ? ` (${extra})` : ''}`;
  }).join(' · ') || '-';
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const { groups, stats } = collect(opts.files);
  console.log(`Read ${stats.lines} log lines: ${stats.beacons} beacon parts, ${stats.selftest} self-test, ${stats.invalid.length} invalid, ${stats.badJson} not JSON.`);
  for (const m of stats.invalid.slice(0, 10)) console.log(`  invalid: ${m}`);
  const done = [];
  for (const g of [...groups.values()].sort((a, b) => (a.first ?? 0) - (b.first ?? 0))) {
    const res = decodeGroup(g);
    if (res.error) { console.log(`\n!! ${g.dev} · ${g.run}: ${res.error}`); continue; }
    const r = res.report;
    const file = join(opts.out, `${g.dev}-${g.run}.json`);
    const doc = {
      decoder: { decodedAt: new Date().toISOString(), parts: g.of, duplicatesThatDiffered: g.conflicts, masked: res.masked,
        firstPartAt: g.first ? new Date(g.first * 1000).toISOString() : null, lastPartAt: g.last ? new Date(g.last * 1000).toISOString() : null },
      report: r,
    };
    if (!opts.dryRun) { mkdirSync(opts.out, { recursive: true }); writeFileSync(file, JSON.stringify(doc, null, 2) + '\n'); }
    done.push({ g, r });
    const a = r.answers ?? {}, acc = r.provider?.account, epg = r.provider?.epg, ar = r.arabic ?? {};
    console.log(`\n== ${g.dev} · ${g.run} · sent ${r.sentAt} · ${g.of} parts${opts.dryRun ? '' : ` → ${shown(file)}`}`);
    if (res.masked) console.log(`   WARNING  ${res.masked} string(s) looked like a URL, tailnet name or credential and were masked`);
    console.log(`   engine   ${engine(r.facts)} · page ${r.page?.protocol} ${r.page?.originKind}`);
    console.log(`   screen   ${r.facts?.screen?.w}x${r.facts?.screen?.h} (dpr ${r.facts?.dpr}), viewport ${r.facts?.viewport?.w}x${r.facts?.viewport?.h} · hls.js ${r.facts?.hlsjs?.version ?? 'absent'} supported ${yn(r.facts?.hlsjs?.supported)}`);
    console.log(`   back     ${backLine(r)}`);
    console.log(`   storage  ${storageLine(r)}`);
    console.log(`   lists    ${listsLine(r)}`);
    console.log(`   arabic   joined ${a['arabic.joined'] ?? '-'} · rtl ${a['arabic.rtl'] ?? '-'} · digits ${a['arabic.digits'] ?? '-'} · shaping ratio ${ar.ratio ?? '-'}`);
    console.log(`   account  ${acc ? (acc.ok ? `ok, ${acc.ms} ms, active_cons ${acc.hasActiveCons ? acc.activeCons : 'absent'}` : `FAIL ${acc.error}`) : '-'} · EPG ${epg ? (epg.ok ? `${epg.listings} entries` : `no (${epg.error ?? 'empty'})`) : '-'} · found ${JSON.stringify(r.provider?.found ?? {})}`);
    console.log(`   play     ${playLine(r)}`);
    console.log(`   https    this device ${a['https.thisDevice'] ?? '-'} · laptop ${a['https.laptop'] ?? '-'} · presses from Home ${a['tv.pressesFromHome'] ?? '-'}`);
    console.log(`   errors   ${r.errors?.length ?? 0} script errors · ${r.csp?.length ?? 0} CSP violations${r.csp?.length ? ` (${r.csp.map((c) => c.directive).join(', ')})` : ''}`);
  }
  // Latest decoded run per device.
  const latest = new Map();
  for (const x of done) latest.set(x.g.dev, x);
  if (latest.size) {
    console.log('\nLatest per device:');
    const rows = [['device', 'run', 'engine', 'IDB kept', 'Back key/pop', 'play pass/total']];
    for (const { g, r } of latest.values()) {
      const tests = new Map();
      for (const p of r.playback ?? []) if (p.leg !== 'a') tests.set(p.test, p.result);
      const pass = [...tests.values()].filter((v) => v === 'pass').length;
      const keyBack = (r.keys ?? []).some((k) => k.summary?.backKeydown) || (r.back?.keydowns ?? []).length > 0;
      rows.push([g.dev, g.run, engine(r.facts), r.storage?.idb?.prev ? 'yes' : 'no', `${yn(keyBack)}/${r.back?.popstates ?? 0}`, `${pass}/${tests.size}`]);
    }
    const w = rows[0].map((_, i) => Math.max(...rows.map((row) => String(row[i]).length)));
    for (const row of rows) console.log(('  ' + row.map((c, i) => String(c).padEnd(w[i])).join('  ')).trimEnd());
  }
  if (!done.length) console.log('\nNo complete report found.');
}

main();
