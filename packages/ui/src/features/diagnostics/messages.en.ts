// The Diagnostics screen's words in English (US-52a; PRD US-52; 05 §4.13, §4.15.2). Technical
// names stay as the app knows them in both languages: error codes and operations (05 §4.14.1
// "Details"), key names and codes, playback engines, the build ID.

export const diagnosticsEn = {
  'diagnostics.title': 'Diagnostics',

  /** The facts (05 §4.13 wireframe: "App · Interface · Content rules"), label then value. */
  'diagnostics.facts': 'About this device',
  'diagnostics.fact.app': 'App',
  'diagnostics.fact.build': 'Build',
  'diagnostics.fact.interface': 'Interface',
  'diagnostics.fact.rules': 'Content rules',
  'diagnostics.fact.device': 'Device data',
  'diagnostics.fact.engine': import.meta.env.SALON_ANDROID ? 'Page’s engine' : 'Browser engine',
  'diagnostics.fact.browser': import.meta.env.SALON_ANDROID ? 'Page’s own name' : 'Browser',
  'diagnostics.fact.screen': 'Screen',
  /** The Android app's own lines (AND-06): what it says of the device. */
  'diagnostics.fact.android': 'Android app',
  'diagnostics.fact.pictures': 'Pictures in hardware',
  'diagnostics.fact.sound': 'Sound decoded here',
  'diagnostics.fact.sound.out': 'Sound sent undecoded',
  'diagnostics.android': (version: string, code: string, level: string) =>
    `${version} (${code}) · Android API ${level}`,
  'diagnostics.android.memory': (gigabytes: string) => `${gigabytes} GB of memory`,
  'diagnostics.android.lowram': 'short of memory, says Android',
  /** "HEVC 2160p": the tallest picture it takes. */
  'diagnostics.codec.height': (codec: string, height: string) => `${codec} ${height}p`,
  'diagnostics.codecs.none': 'None',
  'diagnostics.fact.player': 'Last player',
  'diagnostics.fact.plays': 'Plays',
  'diagnostics.fact.storage': 'Logs kept',
  /** TMDB, which the home server asks (CMP-06). The line is there only when it is set up. */
  'diagnostics.fact.films': 'Film database',
  'diagnostics.films.present': 'The home server has its key',
  'diagnostics.films.missing': 'Its key is missing on the home server',
  'diagnostics.films.refused': 'It refuses the home server’s key',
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
  'diagnostics.touch': 'touch screen',
  'diagnostics.touch.none': 'no touch',
  'diagnostics.size': (width: string, height: string) => `${width} × ${height}`,
  /** PRD M8: plays that start without a manual retry. */
  'diagnostics.plays': (started: string, plays: string, rate: string) =>
    `${started} of ${plays} started (${rate})`,
  'diagnostics.plays.none': 'None yet',
  'diagnostics.player.none': 'None yet',
  'diagnostics.plays.excluded': (count: string) => `${count} left out: provider or device`,
  'diagnostics.plays.dropped': (count: string) => `${count} stopped while playing`,
  'diagnostics.plays.since': (date: string) => `since ${date}`,
  'diagnostics.percent': (value: string) => `${value} %`,
  'diagnostics.storage.open': 'On this device',
  'diagnostics.storage.closed': 'Opening…',
  'diagnostics.storage.memory': 'For this session only: this device didn’t keep them',
  'diagnostics.storage.dropped': (count: string) => `${count} lost`,

  /** The device report (US-52b; US-52 AC5): what the browser says it plays, one line each. */
  'diagnostics.formats': import.meta.env.SALON_ANDROID
    ? 'What this device plays'
    : 'What this browser says it plays',
  'diagnostics.format.live': import.meta.env.SALON_ANDROID ? 'Live TV' : 'Live TV, browser',
  'diagnostics.format.live.hlsjs': 'Live TV, hls.js',
  'diagnostics.format.live.hevc': import.meta.env.SALON_ANDROID
    ? 'Live TV in HEVC'
    : 'Live TV in HEVC, hls.js',
  'diagnostics.format.h264': 'HD film, H.264',
  'diagnostics.format.h264.uhd': '4K film, H.264',
  'diagnostics.format.hevc': 'HD film, HEVC',
  'diagnostics.format.hevc.uhd': '4K film, HEVC',
  'diagnostics.format.hevc.uhd.tenbit': '4K film, HEVC 10-bit',
  'diagnostics.format.mkv': 'MKV file',
  'diagnostics.format.ts': 'TS file',
  'diagnostics.format.avi': 'AVI file',
  'diagnostics.format.ac3': 'Dolby sound, AC-3',
  'diagnostics.format.eac3': 'Dolby sound, E-AC-3',
  'diagnostics.format.dts': 'DTS sound',
  'diagnostics.format.yes': 'Yes',
  'diagnostics.format.no': 'No',
  'diagnostics.format.unsure': import.meta.env.SALON_ANDROID
    ? 'The page isn’t sure'
    : 'The browser isn’t sure',
  'diagnostics.format.unknown': 'Not known',
  'diagnostics.format.stutters': 'may stutter',
  /** The capability table believes the opposite. */
  'diagnostics.format.expects.yes': 'Salon expects yes',
  'diagnostics.format.expects.no': 'Salon expects no',

  /** The key test (US-52 AC5): the only place that records keys. */
  'diagnostics.test': 'Test the keys',
  'diagnostics.test.title': 'Key test',
  'diagnostics.test.sentence':
    'Press the keys one by one: each one shows here. The test ends with Back, or after 30 seconds without a key.',
  'diagnostics.test.empty': 'No key yet.',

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
  'diagnostics.keys.empty': 'No key yet. Only “Test the keys” records them.',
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
  /** In the key test, when the key's code is its name. */
  'diagnostics.key.number': (keyCode: string) => `code ${keyCode}`,
  'diagnostics.key.unnamed': '(no name)',
  'diagnostics.key.held': 'held',
  'diagnostics.key.popstate': 'Back from the browser',
  'diagnostics.action.up': 'Up',
  'diagnostics.action.down': 'Down',
  'diagnostics.action.left': 'Left',
  'diagnostics.action.right': 'Right',
  'diagnostics.action.ok': 'OK',
  'diagnostics.action.back': 'Back',
  'diagnostics.action.menu': 'Menu',
  'diagnostics.action.playpause': 'Play/pause',
  'diagnostics.action.play': 'Play',
  'diagnostics.action.pause': 'Pause',
  'diagnostics.action.stop': 'Stop',
  'diagnostics.action.fastforward': 'Fast forward',
  'diagnostics.action.rewind': 'Rewind',
  'diagnostics.action.channelup': 'Channel +',
  'diagnostics.action.channeldown': 'Channel −',
  'diagnostics.action.red': 'Red',
  'diagnostics.action.green': 'Green',
  'diagnostics.action.yellow': 'Yellow',
  'diagnostics.action.blue': 'Blue',
  'diagnostics.action.digit': (digit: string) => `Digit ${digit}`,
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
