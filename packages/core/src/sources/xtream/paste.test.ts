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
    ['two fields on one line', 'Username: USER Password: PASS', null],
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
