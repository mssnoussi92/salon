import { describe, expect, it } from 'vitest';
import type { SourceSecrets } from '../../domain/index.ts';
import type { PasteResult } from '../../ports/index.ts';
import type { XtreamConfig } from './config.ts';
import { MAX_PASTE_LENGTH, parseXtreamPaste } from './paste.ts';

// Placeholders only (AGENTS.md rule 2): provider.example, USER, PASS, documentation addresses.
// The messages are written for these tests; they copy no provider's wording.
const RLM = String.fromCharCode(0x200f);
const LRM = String.fromCharCode(0x200e);
const ZWSP = String.fromCharCode(0x200b);
const ZWJ = String.fromCharCode(0x200d);
const VS16 = String.fromCharCode(0xfe0f);
const KEYCAP = String.fromCharCode(0x20e3);
const SERVER = 'http://provider.example:8080';
const GET_PHP = `${SERVER}/get.php?username=USER&password=PASS&type=m3u_plus&output=ts`;

type Expected = PasteResult<XtreamConfig> | null;

/** What a paste gives: the server's baseUrl (or nothing) and the secrets found. */
function gives(baseUrl: string | undefined, secrets: SourceSecrets = {}): Expected {
  const hasSecrets = secrets.username !== undefined || secrets.password !== undefined;
  return {
    ...(baseUrl === undefined ? {} : { config: { baseUrl } }),
    ...(hasSecrets ? { secrets } : {}),
  };
}

const ALL = gives(SERVER, { username: 'USER', password: 'PASS' });
const lines = (...text: readonly string[]): string => text.join('\n');

describe('parseXtreamPaste: links (US-03 AC1)', () => {
  it.each<readonly [string, Expected]>([
    // (a), (b), (c) word for word, then the same with what pasting adds around them.
    [GET_PHP, ALL],
    [`${SERVER}/player_api.php?username=USER&password=PASS`, ALL],
    [`${SERVER}/live/USER/PASS/1234.ts`, ALL],
    [`${SERVER}/movie/USER/PASS/92001.mkv`, ALL],
    [`${SERVER}/series/USER/PASS/93001.mp4`, ALL],
    [`  ${GET_PHP}\n`, ALL],
    [`<${GET_PHP}>`, ALL],
    [`"${GET_PHP}"`, ALL],
    [`${SERVER}/get.php?username=USER&amp;password=PASS&amp;type=m3u_plus`, ALL],
    ['HTTP://Provider.Example:8080/get.php?username=USER&password=PASS', ALL],
    ['provider.example:8080/get.php?username=USER&password=PASS', ALL],
    ['http://USER:PASS@provider.example:8080', ALL],
    ['USER:PASS@provider.example:8080', ALL],
    // An https link is kept as typed (US-02 AC3); the form flags it.
    [
      'https://provider.example/get.php?username=USER&password=PASS',
      gives('https://provider.example', { username: 'USER', password: 'PASS' }),
    ],
    // Only one credential in the link: only that one is filled.
    [`${SERVER}/get.php?username=USER`, gives(SERVER, { username: 'USER' })],
    // A server address on its own fills the server alone.
    ['provider.example:8080', gives(SERVER)],
    [' HTTP://Provider.Example:8080/ ', gives(SERVER)],
    ['pass.example:8080', gives('http://pass.example:8080')],
    ['192.0.2.10:8080', gives('http://192.0.2.10:8080')],
    // A link in a sentence.
    [`Your playlist is ${GET_PHP} enjoy`, ALL],
    [`See ${SERVER}/live/USER/PASS/1234.ts.`, ALL],
    [`Playlist (${GET_PHP}).`, ALL],
    [`*${GET_PHP}*`, ALL],
    [`[Playlist](${GET_PHP})`, ALL],
    // A parameter given twice with the same value agrees with itself.
    [`${SERVER}/get.php?username=USER&password=PASS&username=USER`, ALL],
    // Punctuation that may end the sentence or the password: that field is not guessed.
    [`${SERVER}/get.php?username=USER&password=PASS!`, gives(SERVER, { username: 'USER' })],
    [
      `Your link: ${SERVER}/get.php?username=USER&password=PASS.`,
      gives(SERVER, { username: 'USER' }),
    ],
    [`${SERVER}/get.php?password=PASS&username=USER.`, gives(SERVER, { password: 'PASS' })],
    [`${SERVER}/get.php?username=USER&password=PASS&type=m3u.`, ALL],
  ])('%j', (text, expected) => {
    expect(parseXtreamPaste(text)).toStrictEqual(expected);
  });
});

describe('parseXtreamPaste: labelled lines (US-03 AC2)', () => {
  it.each<readonly [string, string, Expected]>([
    // Every label of US-03 AC2, without regard to case.
    [
      'server, username, password',
      lines(`Server: ${SERVER}`, 'Username: USER', 'Password: PASS'),
      ALL,
    ],
    ['url, user, pass', lines(`URL: ${SERVER}`, 'User: USER', 'Pass: PASS'), ALL],
    ['host, login', lines('HOST: provider.example:8080', 'LOGIN: USER', 'PASSWORD: PASS'), ALL],
    [
      'serveur, utilisateur, mot de passe',
      lines('Serveur : provider.example:8080', 'Utilisateur : USER', 'Mot de passe : PASS'),
      ALL,
    ],
    ['portal', lines(`portal: ${SERVER}/c/`, 'username: USER', 'password: PASS'), ALL],
    [
      '= and the full-width colon',
      lines(`server = ${SERVER}`, `username${String.fromCharCode(0xff1a)}USER`, 'password=PASS'),
      ALL,
    ],
    [
      'no space after the separator',
      lines(`Server:${SERVER}`, 'Username:USER', 'Password:PASS'),
      ALL,
    ],
    [
      'the value on the next line',
      lines('Server:', SERVER, '', 'Username:', 'USER', 'Password:', '', 'PASS'),
      ALL,
    ],
    [
      'an address line after a label',
      lines('Server:', 'user.example:8080', 'Username: USER', 'Password: PASS'),
      gives('http://user.example:8080', { username: 'USER', password: 'PASS' }),
    ],
    [
      'Windows line ends',
      [`Server: ${SERVER}`, 'Username: USER', 'Password: PASS'].join('\r\n'),
      ALL,
    ],
    [
      'a message in English, with emoji and bold',
      lines(
        '✅ *Your subscription is ready*',
        `🌐 *URL:* ${SERVER}`,
        '👤 *Username:* USER',
        '🔑 *Password:* `PASS`',
        '📅 *Expires:* 2027-12-31',
        '📶 Max connections: 1',
        'Status: Active',
        'Thank you!',
      ),
      ALL,
    ],
    [
      'a message in French',
      lines(
        'Bonjour, voici vos identifiants :',
        'Adresse du serveur : provider.example',
        'Port : 8080',
        "Nom d'utilisateur : « USER »",
        'Mot de passe : PASS',
        "Date d'expiration : 31/12/2027",
        'Lien M3U : ' + GET_PHP,
      ),
      ALL,
    ],
    [
      'French: identifiant, mdp, lien',
      lines(`Lien : ${SERVER}`, 'Identifiant : USER', 'MDP : PASS'),
      ALL,
    ],
    [
      'a message in Arabic, with bidi marks',
      lines(
        'مرحبا، هذه بيانات اشتراكك',
        `${RLM}السيرفر: ${LRM}${SERVER}${LRM}`,
        `${RLM}اسم المستخدم: ${LRM}USER`,
        `${RLM}كلمة المرور: ${LRM}PASS`,
        'تاريخ الانتهاء: 2027-12-31',
      ),
      ALL,
    ],
    [
      'Arabic: host, port in Arabic-Indic digits, user, secret number',
      lines('الهوست: provider.example', 'البورت: ٨٠٨٠', 'اليوزر: USER', 'الرقم السري: PASS'),
      ALL,
    ],
    [
      'Arabic: link, Eastern Arabic-Indic port, password',
      lines('الرابط: provider.example', 'المنفذ: ۸۰۸۰', 'يوزرنيم: USER', 'كلمة السر: PASS'),
      ALL,
    ],
    [
      'Arabic diacritics and the tatweel in a label',
      lines('السِّيرفر: provider.example:8080', 'المستـخدم: USER', 'الباسورد: PASS'),
      ALL,
    ],
    // Host and Port on separate lines.
    ['a Port line', lines('Host: provider.example', 'Port: 8080', 'User: USER', 'Pass: PASS'), ALL],
    ['a Port line that agrees', lines('Host: provider.example:8080', 'Port: 8080'), gives(SERVER)],
    ['Port 80', lines('Host: provider.example', 'Port: 80'), gives('http://provider.example')],
    [
      'a numbered list',
      lines('1. Server: provider.example:8080', '2. Username: USER', '3. Password: PASS'),
      ALL,
    ],
    ['a bare query line', lines(`Server: ${SERVER}`, '?username=USER&amp;password=PASS'), ALL],
    [
      'a query line alone',
      'username=USER&password=PASS',
      gives(undefined, { username: 'USER', password: 'PASS' }),
    ],
    ['only a username', 'Username: USER', gives(undefined, { username: 'USER' })],
    // A labelled server wins over a link on another host; that link's account is not used.
    [
      'a link to another host',
      lines(
        'Server: provider.example:8080',
        'Username: USER',
        'Password: PASS',
        'Backup: http://other.example/get.php?username=OTHER&password=OTHER',
      ),
      ALL,
    ],
    // `Host` names the server; `M3U URL` gives way to it.
    [
      'Host over M3U URL',
      lines(
        'Host: provider.example:8080',
        'M3U URL: http://other.example/get.php?username=USER&password=PASS',
        'Username: USER',
      ),
      gives(SERVER, { username: 'USER' }),
    ],
    // The guide's address is never the server.
    [
      'an EPG line',
      lines('EPG URL: http://epg.example:8080', 'Host: provider.example:8080'),
      gives(SERVER),
    ],
    ['an XMLTV line only', 'XMLTV: http://epg.example:8080', null],
  ])('%s', (_name, text, expected) => {
    expect(parseXtreamPaste(text)).toStrictEqual(expected);
  });
});

describe('parseXtreamPaste: never guesses', () => {
  it.each<readonly [string, string, Expected]>([
    [
      'two usernames',
      lines(`Server: ${SERVER}`, 'Username: USER', 'User: OTHER', 'Password: PASS'),
      gives(SERVER, { password: 'PASS' }),
    ],
    [
      'a label and a link disagree',
      lines('Username: OTHER', GET_PHP),
      gives(SERVER, { password: 'PASS' }),
    ],
    // Every value of a parameter given twice counts: two different ones leave the field out.
    ['a link with two usernames', `${SERVER}/get.php?username=USER&username=OTHER`, gives(SERVER)],
    [
      'a link with two passwords',
      `${SERVER}/get.php?username=USER&password=PASS&password=OTHER`,
      gives(SERVER, { username: 'USER' }),
    ],
    [
      'a query line with two usernames',
      'username=USER&username=OTHER&password=PASS',
      gives(undefined, { password: 'PASS' }),
    ],
    // `[URL](URL)` is one link to the URL pattern; its two `password=` values disagree.
    [
      'a Markdown link around the same link',
      `[${SERVER}/get.php?username=USER&password=PASS](${SERVER}/get.php?username=USER&password=PASS)`,
      gives(SERVER, { username: 'USER' }),
    ],
    [
      'two servers',
      lines('Server: provider.example:8080', 'Server: backup.example:8080', 'Username: USER'),
      gives(undefined, { username: 'USER' }),
    ],
    // Which account the links' credentials belong to is unknown, so none is taken.
    [
      'two links to two hosts',
      lines(GET_PHP, 'http://other.example/get.php?username=USER&password=PASS'),
      null,
    ],
    [
      'a Port line against the typed port',
      lines('Host: provider.example:8080', 'Port: 25461', 'User: USER'),
      gives(undefined, { username: 'USER' }),
    ],
    ['two Port lines', lines('Host: provider.example', 'Port: 8080', 'Port: 8081'), null],
    ['a value of two words', lines(`Server: ${SERVER}`, 'Password: PA SS'), gives(SERVER)],
    [
      'a value and a word in another script',
      lines(`Server: ${SERVER}`, 'Username: USER فقط'),
      gives(SERVER),
    ],
    ['one label for two fields', 'Username / Password: USER / PASS', null],
    ['a sentence, not a label', 'Please keep your username and password safe: thanks', null],
    ['a server word that is not an address', lines('Server: Online', 'Server time: 12:00'), null],
    [
      'a port out of range',
      lines('Host: provider.example', 'Port: 99999'),
      gives('http://provider.example'),
    ],
    ['a control character in a value', `Username: US${String.fromCharCode(7)}ER`, null],
  ])('%s', (_name, text, expected) => {
    expect(parseXtreamPaste(text)).toStrictEqual(expected);
  });
});

/** US-03b: the shape the owner's providers send, on placeholders. The joiner is stripped. */
const ONE_LINE = `👩${ZWJ} User: USER 🔑 Pass: PASS 📡 Host: ${SERVER}`;
const FULL_WIDTH_COLON = String.fromCharCode(0xff1a);
const HOST_EXAMPLE = 'http://host.example:8080';

describe('parseXtreamPaste: several fields on one line (US-03b)', () => {
  it.each<readonly [string, string, Expected]>([
    ['the one-line message', ONE_LINE, ALL],
    // Any order, with or without emoji, with or without a space after the separator.
    ['no emoji', `User: USER Pass: PASS Host: ${SERVER}`, ALL],
    ['the host first', `📡 Host: ${SERVER} 👩 User: USER 🔑 Pass: PASS`, ALL],
    ['the password first, no emoji', `Pass: PASS Host: ${SERVER} User: USER`, ALL],
    ['no space after the colons', `User:USER Pass:PASS Host:${SERVER}`, ALL],
    ['emoji against the labels', `👩User:USER 🔑Pass:PASS 📡Host:${SERVER}`, ALL],
    [
      'two fields, no server',
      'Username: USER Password: PASS',
      gives(undefined, { username: 'USER', password: 'PASS' }),
    ],
    [
      '= and the full-width colon',
      `username=USER password${FULL_WIDTH_COLON}PASS server = ${SERVER}`,
      ALL,
    ],
    [
      'a space before the colons',
      'Serveur : provider.example:8080 Utilisateur : USER MDP : PASS',
      ALL,
    ],
    ['Arabic labels', `اسم المستخدم: USER 🔑 كلمة المرور: PASS 🌐 السيرفر: ${SERVER}`, ALL],
    // A heading before the fields: a label after its separator starts a field, it is no value.
    ['a heading', `Login details: 👤 User: USER 🔑 Pass: PASS 📡 Host: ${SERVER}`, ALL],
    ['a heading, no emoji', `Here are your details: User: USER Pass: PASS Host: ${SERVER}`, ALL],
    // Emoji with a joiner or a variation selector, and other decoration, before a label.
    [
      'a joiner and variation selectors',
      `👨${ZWJ}💻 User: USER 🔑${VS16} Pass: PASS 🌐${VS16} Host: ${SERVER}`,
      ALL,
    ],
    [
      'arrows, squares and bold labels',
      `➡${VS16} *User:* USER ▪${VS16} *Pass:* \`PASS\` ▪${VS16} *Host:* ${SERVER}`,
      ALL,
    ],
    [
      'keycap numbers',
      `1${VS16}${KEYCAP} User: USER 2${VS16}${KEYCAP} Pass: PASS 3${VS16}${KEYCAP} Host: ${SERVER}`,
      ALL,
    ],
    ['a numbered list', `1. User: USER 2. Pass: PASS 3. Host: ${SERVER}`, ALL],
    // Other labelled information ends the value before it and is not read.
    [
      'other information between the fields',
      `👩${ZWJ} User: USER 📅 Exp: 2027-01-01 👥 Max connections: 1 ✅ Status: Active 🔑 Pass: PASS 📡 Host: ${SERVER}`,
      ALL,
    ],
    [
      'other information after the fields',
      `${ONE_LINE} 📅 Exp: 2027-01-01 👥 Max connections: 1 ✅ Status: Active`,
      ALL,
    ],
    [
      'one-word labels of other information, no emoji',
      `User: USER Exp: 2027-01-01 Pass: PASS Status: Active Host: ${SERVER}`,
      ALL,
    ],
    // `host:` in an address or a value never starts a field; the address keeps its port.
    [
      'host: in the address',
      `User: USER Host: ${HOST_EXAMPLE} Pass: PASS`,
      gives(HOST_EXAMPLE, { username: 'USER', password: 'PASS' }),
    ],
    [
      'host: in the address, no spaces',
      `Host:${HOST_EXAMPLE} User:USER Pass:PASS`,
      gives(HOST_EXAMPLE, { username: 'USER', password: 'PASS' }),
    ],
    [
      'host: in a password',
      `User: USER Pass: host:1 Host: ${SERVER}`,
      gives(SERVER, { username: 'USER', password: 'host:1' }),
    ],
    // A value that is a label word; a label word right after a separator is its field's value.
    [
      'label words as values',
      `User: user Pass: pass Host: ${SERVER}`,
      gives(SERVER, { username: 'user', password: 'pass' }),
    ],
    [
      'a password that is a label and a separator',
      `User: USER Pass: pass:1 Host: ${SERVER}`,
      gives(SERVER, { username: 'USER', password: 'pass:1' }),
    ],
    [
      'the same, no spaces',
      `Pass:pass:1 User:USER Host:${SERVER}`,
      gives(SERVER, { username: 'USER', password: 'pass:1' }),
    ],
    // A host without a scheme, and a Port field.
    ['a host without a scheme', 'User: USER Pass: PASS Host: provider.example:8080', ALL],
    ['a Port field', 'Host: provider.example Port: 8080 User: USER Pass: PASS', ALL],
    // An M3U link with credentials on the line: Host names the server, the values must agree.
    ['an M3U link', `📡 Host: ${SERVER} 🔗 M3U: ${GET_PHP}`, ALL],
    [
      'an M3U link that disagrees',
      `👩 User: OTHER 📡 Host: ${SERVER} 🔗 M3U: ${GET_PHP}`,
      gives(SERVER, { password: 'PASS' }),
    ],
    [
      'an M3U link to another host',
      'Host: provider.example:8080 M3U: http://other.example/get.php?username=OTHER&password=OTHER User: USER Pass: PASS',
      ALL,
    ],
    // One field per line still reads, and so do lines that mix both.
    [
      'one field per line',
      lines(`👩${ZWJ} User: USER`, '🔑 Pass: PASS', `📡 Host: ${SERVER}`),
      ALL,
    ],
    ['two lines', lines('User: USER Pass: PASS', `Host: ${SERVER}`), ALL],
    ['the last value on the next line', lines('User: USER Pass: PASS Host:', SERVER), ALL],
  ])('%s', (_name, text, expected) => {
    expect(parseXtreamPaste(text)).toStrictEqual(expected);
  });

  it.each([' | ', ' - ', ', ', ' • ', '\t', '   '])('fields separated by %j', (separator) => {
    const read = (...fields: readonly string[]) => parseXtreamPaste(fields.join(separator));
    expect(read(`Host: ${SERVER}`, 'User: USER', 'Pass: PASS')).toStrictEqual(ALL);
    // A label of several words after a separator: the value before it is still one token.
    expect(
      read('Adresse du serveur : provider.example:8080', "Nom d'utilisateur : USER", 'MDP : PASS'),
    ).toStrictEqual(ALL);
    expect(read('User: USER', 'Max connections: 1', 'Pass: PASS', `Host: ${SERVER}`)).toStrictEqual(
      ALL,
    );
  });

  it.each<readonly [string, string, Expected]>([
    [
      'two usernames on one line',
      `User: USER Pass: PASS Host: ${SERVER} User: OTHER`,
      gives(SERVER, { password: 'PASS' }),
    ],
    // Which words are the value's is unknown when more than one comes before the next separator.
    [
      'a value of two words before the next label',
      `User: USER Pass: PA SS Host: ${SERVER}`,
      gives(SERVER, { username: 'USER' }),
    ],
    [
      'a label of several words right after a value',
      `User: USER Mot de passe : PASS Host: ${SERVER}`,
      gives(SERVER, { password: 'PASS' }),
    ],
    ['a sentence after a value', 'User: USER please send your new password: thanks', null],
    // A label with nothing after its separator is never a value, as on the next line.
    ['a label with no value', 'User: Pass: PASS', gives(undefined, { password: 'PASS' })],
    [
      'an address that is not labelled',
      `User: USER ${SERVER} Pass: PASS`,
      gives(undefined, { password: 'PASS' }),
    ],
    // Without the unsure Host the M3U link names the server, so the two readings give two
    // servers, and the link's credentials belong to only one of them.
    [
      'an unsure Host and an M3U link to another host',
      `Host: http://other.example:80 M3U link: ${GET_PHP}`,
      null,
    ],
  ])('never guesses: %s', (_name, text, expected) => {
    expect(parseXtreamPaste(text)).toStrictEqual(expected);
  });

  // A part whose value may run on (more than one word before the next separator, no break) holds
  // its first token or no value: a field keeps only what both readings give, so the line gives
  // what the same fields one per line give.
  it.each<readonly [string, readonly string[], Expected]>([
    [
      'an unsure password and another one',
      ['Username: USER', 'Password: PASS', 'Old password: OTHER', `Host: ${SERVER}`],
      gives(SERVER, { username: 'USER' }),
    ],
    // US-03c: `RTMP port` and `HTTPS port` are ignored now; those two rows moved to its table.
    [
      'an unsure Port and an old port',
      ['Host: provider.example', 'Port: 8080', 'Old port: 25462', 'User: USER', 'Pass: PASS'],
      gives(undefined, { username: 'USER', password: 'PASS' }),
    ],
    [
      'an unsure server and a backup server',
      ['Server: http://other.example:80', `Backup server: ${SERVER}`, 'User: USER', 'Pass: PASS'],
      gives(undefined, { username: 'USER', password: 'PASS' }),
    ],
    // When both readings agree, the value stays.
    [
      'an unsure Port that the address agrees with',
      [`Host: ${SERVER}`, 'Port: 8080', 'Max connections: 1', 'User: USER', 'Pass: PASS'],
      ALL,
    ],
    [
      'an unsure password given again',
      ['Username: USER', 'Password: PASS', 'Old password: PASS', `Host: ${SERVER}`],
      ALL,
    ],
    [
      'an unsure link to the server of an M3U link',
      [`URL: ${SERVER}`, `M3U link: ${GET_PHP}`],
      ALL,
    ],
    [
      'an unsure Host that an M3U link agrees with',
      [`Host: ${SERVER}`, `M3U link: ${GET_PHP}`],
      ALL,
    ],
  ])('never guesses, as on separate lines: %s', (_name, fields, expected) => {
    expect(parseXtreamPaste(fields.join(' '))).toStrictEqual(expected);
    expect(parseXtreamPaste(lines(...fields))).toStrictEqual(expected);
  });
});

/** US-03c: port labels for another protocol, in every spelling the brief lists. */
const OTHER_PORTS: readonly (readonly [string, string])[] = [
  ['HTTPS port:', '8443'],
  ['https Port:', '8443'],
  ['Port HTTPS:', '8443'],
  ['SSL port:', '443'],
  ['port (ssl):', '443'],
  ['Port [SSL]:', '443'],
  ['TLS port:', '8443'],
  ['RTMP port:', '1935'],
  ['rtmp_port:', '1935'],
  ['HTTPS_PORT=', '8443'],
  ['SSL-Port:', '443'],
  // French: the qualifier after `Port`, a space before the colon.
  ['Port HTTPS :', '8443'],
  ['Port (SSL) :', '443'],
  ['Port RTMP :', '1935'],
  // Arabic port words with the qualifier.
  ['منفذ HTTPS:', '8443'],
  ['بورت RTMP:', '1935'],
];
const CREDENTIALS = ['User: USER', 'Pass: PASS'];
const NO_SERVER = gives(undefined, { username: 'USER', password: 'PASS' });

describe('parseXtreamPaste: ports and addresses of another protocol (US-03c)', () => {
  // The qualified port is ignored, as an EPG line is: the Host and a plain Port read as without it.
  const scenarios: readonly (readonly [string, readonly string[], Expected])[] = [
    ['a Host without its port and a Port line', ['Host: provider.example', 'Port: 8080'], ALL],
    ['a Host with its port', [`Host: ${SERVER}`], ALL],
    ['a Host with its port and a Port line', [`Host: ${SERVER}`, 'Port: 8080'], ALL],
    [
      'a Host without its port, no Port line',
      ['Host: provider.example'],
      gives('http://provider.example', { username: 'USER', password: 'PASS' }),
    ],
  ];
  describe.each(OTHER_PORTS)('%s %s', (label, port) => {
    it.each(scenarios)('%s', (_name, server, expected) => {
      const other = `${label} ${port}`;
      const fields = [...server, other, ...CREDENTIALS];
      expect(parseXtreamPaste(lines(...fields))).toStrictEqual(expected);
      // One line: with breaks between the fields (`|`, emoji), and with the label first, where
      // each value has a label of one word after it, so no value is unsure.
      expect(parseXtreamPaste(fields.join(' | '))).toStrictEqual(expected);
      expect(parseXtreamPaste(fields.map((field) => `🔹 ${field}`).join(' '))).toStrictEqual(
        expected,
      );
      expect(parseXtreamPaste([other, ...server, ...CREDENTIALS].join(' '))).toStrictEqual(
        expected,
      );
    });
  });

  it.each<readonly [string, string, Expected]>([
    // The owner's one-line format with the extra ports (placeholders).
    ['the one-line message with an HTTPS port', `${ONE_LINE} 🔒 HTTPS port: 8443`, ALL],
    [
      'the one-line message with a Port and two other ports',
      `👩${ZWJ} User: USER 🔑 Pass: PASS 📡 Host: provider.example 🔌 Port: 8080 🔒 HTTPS port: 8443 📺 RTMP port: 1935`,
      ALL,
    ],
    [
      'the one-line message, a Host without its port and an HTTPS port only',
      `📡 Host: provider.example 🔒 HTTPS port: 8443 👩 User: USER 🔑 Pass: PASS`,
      gives('http://provider.example', { username: 'USER', password: 'PASS' }),
    ],
    // A label of one token after a value leaves it sure, without a break.
    ['rtmp_port after the Host', `User: USER Pass: PASS Host: ${SERVER} rtmp_port: 1935`, ALL],
    [
      'HTTPS_PORT after a Port',
      'Host: provider.example Port: 8080 HTTPS_PORT: 8443 User: USER Pass: PASS',
      ALL,
    ],
    // A plain Port keeps working beside them, whatever its spelling.
    [
      'an HTTP port and an HTTPS port',
      lines('Host: provider.example', 'HTTP port: 8080', 'HTTPS port: 8443', ...CREDENTIALS),
      ALL,
    ],
    [
      'a value on the next line',
      lines('Host: provider.example', 'HTTPS port:', '8443', 'Port:', '8080'),
      gives(SERVER),
    ],
    // A bare label never takes an ignored line as its value: that line is a label.
    [
      'a bare password label before an RTMP port line',
      lines(`Host: ${SERVER}`, 'Password:', 'rtmp_port:1935', 'User: USER'),
      gives(SERVER, { username: 'USER' }),
    ],
    [
      'a bare username label before an EPG line',
      lines(`Host: ${SERVER}`, 'Username:', 'EPG:http://epg.example:8080'),
      gives(SERVER),
    ],
  ])('%s', (_name, text, expected) => {
    expect(parseXtreamPaste(text)).toStrictEqual(expected);
  });

  it.each<readonly [string, string, Expected]>([
    // Two plain ports, or a plain port against the typed one, still disagree.
    [
      'two Port lines and an HTTPS port',
      lines('Host: provider.example', 'Port: 8080', 'Port: 8081', 'HTTPS port: 8443'),
      null,
    ],
    [
      'a Port line against the typed port, and an RTMP port',
      lines(`Host: ${SERVER}`, 'Port: 25461', 'RTMP port: 1935', 'User: USER'),
      gives(undefined, { username: 'USER' }),
    ],
    // A label of two words after a value and one space: the value before may run on (US-03b).
    [
      'a Port before an HTTPS port, one space',
      'Host: provider.example Port: 8080 HTTPS port: 8443 User: USER Pass: PASS',
      NO_SERVER,
    ],
    [
      'a Host with its port before an HTTPS port, one space',
      `User: USER Pass: PASS Host: ${SERVER} HTTPS port: 8443`,
      NO_SERVER,
    ],
    // Both readings agree: the address holds the port.
    [
      'a Host with its port, a Port and an HTTPS port, one space',
      `Host: ${SERVER} Port: 8080 HTTPS port: 8443 User: USER Pass: PASS`,
      ALL,
    ],
  ])('never guesses: %s', (_name, text, expected) => {
    expect(parseXtreamPaste(text)).toStrictEqual(expected);
  });

  // The two rows US-03b checked one line against separate lines: on separate lines the Port
  // now stands; on one line, with one space before the label of two words, it is still unsure.
  it.each<readonly [string, readonly string[]]>([
    [
      'an RTMP port',
      ['Host: provider.example', 'Port: 8080', 'RTMP port: 25462', 'User: USER', 'Pass: PASS'],
    ],
    [
      'an HTTPS port',
      ['Host: provider.example', 'Port: 8080', 'HTTPS port: 8443', 'User: USER', 'Pass: PASS'],
    ],
  ])('a Port and %s: kept on separate lines, unsure on one line', (_name, fields) => {
    expect(parseXtreamPaste(lines(...fields))).toStrictEqual(ALL);
    expect(parseXtreamPaste(fields.join(' '))).toStrictEqual(NO_SERVER);
  });

  // An address labelled for another protocol is ignored too, even when it is the only server:
  // Salon uses the plain-HTTP address (ADR-0013), and that one is not derived from it.
  it.each<readonly [string, string]>([
    ['HTTPS URL:', 'https://provider.example:8443'],
    ['URL (SSL):', 'https://provider.example:8443'],
    ['SSL host:', 'provider.example:8443'],
    ['Host_HTTPS=', 'https://provider.example'],
    ['TLS server:', 'https://provider.example:8443'],
    ['RTMP server:', 'provider.example:1935'],
    ['RTMP URL:', 'rtmp://provider.example:1935/live'],
    ['Serveur HTTPS :', 'https://provider.example:8443'],
    ['Lien SSL :', 'https://provider.example:8443'],
    ['رابط HTTPS:', 'https://provider.example:8443'],
  ])('%s %s', (label, address) => {
    const other = `${label} ${address}`;
    for (const plain of [`Host: ${SERVER}`, `URL: ${SERVER}`]) {
      expect(parseXtreamPaste(lines(plain, other, ...CREDENTIALS))).toStrictEqual(ALL);
      expect(parseXtreamPaste(lines(other, plain, ...CREDENTIALS))).toStrictEqual(ALL);
      expect(parseXtreamPaste([plain, other, ...CREDENTIALS].join(' | '))).toStrictEqual(ALL);
    }
    expect(parseXtreamPaste(`${ONE_LINE} 🔒 ${other}`)).toStrictEqual(ALL);
    expect(parseXtreamPaste(lines(other, ...CREDENTIALS))).toStrictEqual(NO_SERVER);
    expect(parseXtreamPaste(lines(other, 'Port: 8080'))).toBeNull();
    expect(parseXtreamPaste(other)).toBeNull();
  });

  // A link that carries credentials is still read wherever it is (US-03 AC1), as an EPG link is.
  it.each<readonly [string, string, Expected]>([
    [
      'an https link with credentials alone',
      'HTTPS M3U: https://provider.example:8443/get.php?username=USER&password=PASS',
      gives('https://provider.example:8443', { username: 'USER', password: 'PASS' }),
    ],
    [
      'an https link with credentials beside the Host',
      lines(
        `Host: ${SERVER}`,
        'HTTPS M3U: https://provider.example:8443/get.php?username=USER&password=PASS',
      ),
      gives(SERVER),
    ],
  ])('%s', (_name, text, expected) => {
    expect(parseXtreamPaste(text)).toStrictEqual(expected);
  });
});

describe('parseXtreamPaste: unrecognised text is null (US-03 AC4)', () => {
  it.each([
    '',
    '   ',
    `${RLM}${ZWSP}\n`,
    'hello',
    'online',
    'USER',
    'Thank you for your purchase!',
    'Expires: 2027-12-31',
    'Status: Active',
    'ftp://provider.example/get.php?username=USER&password=PASS',
    'http://',
    `${'x'.repeat(MAX_PASTE_LENGTH)}${GET_PHP}`,
  ])('%j', (text) => {
    expect(parseXtreamPaste(text)).toBeNull();
  });

  it('parses text of exactly the maximum length', () => {
    const text = `${GET_PHP}${' '.repeat(MAX_PASTE_LENGTH - GET_PHP.length)}`;
    expect(text).toHaveLength(MAX_PASTE_LENGTH);
    expect(parseXtreamPaste(text)).toStrictEqual(ALL);
  });
});

describe('parseXtreamPaste: the split', () => {
  it.each([
    GET_PHP,
    `${SERVER}/live/USER/PASS/1234.ts`,
    'USER:PASS@provider.example:8080',
    lines(`URL: ${GET_PHP}`, 'Username: USER', 'Password: PASS'),
  ])('%j: the config holds the address only', (text) => {
    const result = parseXtreamPaste(text);
    expect(result?.config).toStrictEqual({ baseUrl: SERVER });
    expect(JSON.stringify(result?.config)).not.toMatch(/USER|PASS/);
    expect(result?.secrets).toStrictEqual({ username: 'USER', password: 'PASS' });
  });
});
