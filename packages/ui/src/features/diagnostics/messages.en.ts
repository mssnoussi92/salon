// The Diagnostics screen's words in English (US-52a; PRD US-52; 05 §4.13, §4.15.2). Technical
// names stay as the app knows them in both languages: error codes and operations (05 §4.14.1
// "Details"), key names and codes, input actions, playback engines, the build ID.

export const diagnosticsEn = {
  'diagnostics.title': 'Diagnostics',
  'diagnostics.back': 'Back',

  /** The facts (05 §4.13 wireframe: "App · Interface · Content rules"), label then value. */
  'diagnostics.facts': 'About this device',
  'diagnostics.fact.app': 'App',
  'diagnostics.fact.build': 'Build',
  'diagnostics.fact.interface': 'Interface',
  'diagnostics.fact.rules': 'Content rules',
  'diagnostics.fact.device': 'Device data',
  'diagnostics.fact.browser': 'Browser',
  'diagnostics.fact.screen': 'Screen',
  'diagnostics.fact.plays': 'Plays',
  'diagnostics.fact.storage': 'Logs kept',
  /** "Salon 0.1.0 · built Sat 12 Dec 2026, 21:40". */
  'diagnostics.app': (version: string, date: string, time: string) =>
    `Salon ${version} · built ${date}, ${time}`,
  'diagnostics.app.test': 'Test build',
  'diagnostics.app.unknown': 'Not known: the version file didn’t load',
  'diagnostics.interface': (mode: string, language: string) =>
    `Mode: ${mode} · Language: ${language}`,
  'diagnostics.auto': (name: string) => `${name} (automatic)`,
  'diagnostics.address': (name: string) => `${name} (from the address)`,
  'diagnostics.chosen': (name: string) => `${name} (chosen in Settings)`,
  /** The rules' `dataVersion`s (US-63 AC14; 07 §8.2). */
  'diagnostics.rules': (languages: string, adult: string) =>
    `Languages version ${languages} · adult keywords version ${adult}`,
  'diagnostics.device': (profile: string, formats: string, keys: string) =>
    `${profile} · formats version ${formats} · remote keys version ${keys}`,
  'diagnostics.screen': (screen: string, window: string, ratio: string) =>
    `${screen} · window ${window} · pixel ratio ${ratio}`,
  'diagnostics.size': (width: string, height: string) => `${width} × ${height}`,
  /** PRD M8: plays that start without a manual retry. */
  'diagnostics.plays': (started: string, plays: string, rate: string) =>
    `${started} of ${plays} started (${rate})`,
  'diagnostics.plays.none': 'None yet',
  'diagnostics.plays.excluded': (count: string) => `${count} left out: provider or device`,
  'diagnostics.plays.dropped': (count: string) => `${count} stopped while playing`,
  'diagnostics.plays.since': (date: string) => `since ${date}`,
  'diagnostics.percent': (value: string) => `${value} %`,
  'diagnostics.storage.open': 'On this device',
  'diagnostics.storage.closed': 'Opening…',
  'diagnostics.storage.memory': 'For this session only: this device didn’t keep them',
  'diagnostics.storage.dropped': (count: string) => `${count} lost`,

  /** The performance log's summary (05 §4.13; US-52 AC2). */
  'diagnostics.perf.title': 'Performance (last 50 events)',
  'diagnostics.perf.event': 'Event',
  'diagnostics.perf.count': 'Count',
  'diagnostics.perf.p50': 'P50',
  'diagnostics.perf.p90': 'P90',
  'diagnostics.perf.app': 'App’s share (P50)',
  'diagnostics.perf.network': 'Network (P50)',
  'diagnostics.perf.empty': 'Timings appear here after you play something.',
  'diagnostics.perf.failed': (count: string) => `${count} failed`,
  'diagnostics.none': '–',
  'diagnostics.type.home': 'Start to usable Home',
  'diagnostics.type.category': 'Open a category',
  'diagnostics.type.posters': 'First posters of a category',
  'diagnostics.type.live': 'Live: OK to first frame',
  'diagnostics.type.zap': 'Zap to first frame',
  'diagnostics.type.vod': 'Film or episode: Play to first frame',
  'diagnostics.type.resume': 'Resume to first frame',
  'diagnostics.seconds': (value: string) => `${value} s`,
  'diagnostics.ms': (value: string) => `${value} ms`,

  'diagnostics.report': 'Show report as text',

  /** The three logs (US-52a): newest first, in a virtual list. */
  'diagnostics.logs': 'Recent events',
  'diagnostics.tab.timings': 'Timings',
  'diagnostics.tab.keys': 'Keys',
  'diagnostics.tab.errors': 'Errors',
  'diagnostics.keys.empty': 'Keys appear here as you press them.',
  'diagnostics.errors.empty': 'No errors so far.',
  'diagnostics.share.app': (value: string) => `app ${value}`,
  'diagnostics.share.network': (value: string) => `network ${value}`,
  'diagnostics.share.settle': (value: string) => `wait ${value}`,
  'diagnostics.cached': 'from the cache',
  'diagnostics.outcome.failed': (code: string) => `failed: ${code}`,
  'diagnostics.item.live': (id: string) => `channel ${id}`,
  'diagnostics.item.movie': (id: string) => `film ${id}`,
  'diagnostics.item.series': (id: string) => `series ${id}`,
  'diagnostics.item.episode': (id: string) => `episode ${id}`,
  'diagnostics.category.live': (id: string) => `Live TV category ${id}`,
  'diagnostics.category.movie': (id: string) => `Movies category ${id}`,
  'diagnostics.category.series': (id: string) => `Series category ${id}`,
  'diagnostics.category.episode': (id: string) => `category ${id}`,
  'diagnostics.key.action': (action: string) => `→ ${action}`,
  'diagnostics.key.unmapped': 'no action',
  'diagnostics.key.code': (code: string, keyCode: string) => `code ${code} · ${keyCode}`,
  'diagnostics.key.unnamed': '(no name)',
  'diagnostics.phase.down': 'pressed',
  'diagnostics.phase.repeat': 'held',
  'diagnostics.phase.up': 'released',
  'diagnostics.key.consumed': 'handled by Salon',
  'diagnostics.key.free': 'left to the browser',
  'diagnostics.key.popstate': 'Back from the browser',
  'diagnostics.level.error': 'Error',
  'diagnostics.level.warn': 'Warning',
  'diagnostics.worker': 'data worker',
  'diagnostics.http': (status: string) => `HTTP ${status}`,

  /** Show report as text (US-52 AC4): a read-only text area, nothing uploaded. */
  'diagnostics.report.title': 'Diagnostics report',
  'diagnostics.report.sentence': 'Nothing here leaves this device. Select the text to copy it.',
  'diagnostics.report.sentence.tv': 'Nothing here leaves this device. Up and Down scroll the text.',
  'diagnostics.report.select': 'Select all',
  'diagnostics.report.close': 'Close',
  'diagnostics.report.heading': 'Salon diagnostics report',
  'diagnostics.report.taken': (at: string) => `Taken ${at}`,
  'diagnostics.report.private':
    'No password, user name, server address or stream link is in this report.',
  'diagnostics.report.counters': 'Plays (M8)',
  'diagnostics.report.started': (count: string) => `started ${count}`,
  'diagnostics.report.failed': 'failed before the first frame',
  'diagnostics.report.dropped': 'stopped after the first frame',
  'diagnostics.report.empty': '(none)',
  'diagnostics.report.line': (label: string, value: string) => `${label}: ${value}`,
};
