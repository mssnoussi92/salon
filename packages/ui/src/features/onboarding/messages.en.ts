// Onboarding's words in English: the welcome (US-01; 05 §4.1; PRD §7 L6), the account form
// (US-02; 05 §4.2, §4.14.1) and its smart paste (US-03; 05 §4.2). The app's name is the shell's
// (`shell.app.name`); a failed check's words are the app's error table's (US-51a, ../errors); Show
// and "Press OK to type" are the kit's.
import type { LoginField, ServerChange } from './fields.ts';

/** What the clean-up did, as 05 §4.2's hint words it ("Added http:// and removed the trailing /"). */
const CHANGE: Readonly<Record<ServerChange, string>> = {
  trimmed: 'removed the spaces',
  'scheme-added': 'added http://',
  lowercased: 'changed it to small letters',
  'credentials-removed': 'took out the username and password',
  'path-removed': 'removed what came after the address',
  'trailing-slash-removed': 'removed the trailing /',
  'default-port-removed': 'removed the default port',
};

/** The form's fields as a sentence names them. */
const FIELD: Readonly<Record<LoginField, string>> = {
  server: 'server address',
  username: 'username',
  password: 'password',
};

/** "a", "a and b", "a, b and c". */
function list(words: readonly string[]): string {
  if (words.length < 2) return words.join('');
  return `${words.slice(0, -1).join(', ')} and ${words[words.length - 1] ?? ''}`;
}

const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

export const onboardingEn = {
  /** 05 §4.1: what to do, by what the home server offers. */
  'onboarding.welcome.start': 'Add your provider account to start.',
  'onboarding.welcome.phone': 'Salon has no account yet. Your phone can send it yours.',
  'onboarding.welcome.silent': 'Your home server doesn’t answer. You can type an account here.',
  /** US-01 AC2: a player with nothing of its own (the full text is About's). */
  'onboarding.welcome.note': 'Salon is a player: it comes with no channels and no films.',
  'onboarding.welcome.add': 'Add an account',
  'onboarding.welcome.type': 'Type it here',
  'onboarding.welcome.again': 'Try again',
  'onboarding.welcome.about': 'About',
  /** PRD §7 L6, the short disclaimer: at the foot of the first-launch screen. */
  'onboarding.welcome.rights': 'You are responsible for having the rights to the sources you add.',
  /** WSK-02: the browser threw Salon's data away (the eviction canary, 03 §6.5). */
  'onboarding.welcome.lost': import.meta.env.SALON_ANDROID
    ? 'This device deleted what Salon had saved, so your account needs to be added again.'
    : 'This browser deleted what Salon had saved on this device, so your account needs to be added again.',
  /** WSK-02: an account is saved, but its session didn't open. */
  'onboarding.welcome.notopened': import.meta.env.SALON_ANDROID
    ? 'Salon couldn’t open your saved account. Add it again, or close Salon and open it again.'
    : 'Salon couldn’t open your saved account. Add it again, or reload the page.',

  /** 05 §4.2 TV wireframe: the form on its own page. */
  'onboarding.form.title': 'Add an account',
  'onboarding.form.lead.tv':
    'Type your provider’s details. Press OK on a field to open the keyboard.',
  'onboarding.form.lead':
    'Type your provider’s details, or paste the link or message they sent you.',
  'onboarding.form.back': 'Back',
  /** WSK-02: the account is saved in this browser's storage (US-10 AC1). */
  'onboarding.form.saved': import.meta.env.SALON_ANDROID
    ? 'Salon saves your account in this app, so you won’t need to type it again here. You can rename or delete it in Accounts.'
    : 'Salon saves your account in this browser, so you won’t need to type it again here. You can rename or delete it in Accounts.',
  /** The browser keeps no data for Salon (03 §6.4): the details live for the page's life. */
  'onboarding.form.page': import.meta.env.SALON_ANDROID
    ? 'This device isn’t letting Salon save anything, so your details last until Salon is closed.'
    : 'This browser isn’t letting Salon save anything, so your details stay on this page only: reloading it asks for them again.',
  'onboarding.form.paste': 'Paste the link or message from your provider',
  'onboarding.form.paste.placeholder': 'Paste here',
  /** 05 §4.2: "Filled in from your paste: server, username, password"; then what is still empty. */
  'onboarding.form.paste.filled': (filled: readonly LoginField[], missing: readonly LoginField[]) =>
    `Filled in from your paste: ${list(filled.map((field) => FIELD[field]))}.${
      missing.length === 0 ? '' : ` Fill in the ${list(missing.map((field) => FIELD[field]))}.`
    }`,
  /** US-03 AC4: nothing changed, and the formats the box reads, listed after it. */
  'onboarding.form.paste.unknown':
    'This text wasn’t recognised, so nothing was changed. Paste one of these:',
  'onboarding.form.paste.format.link': 'a link from your provider with get.php or player_api.php',
  'onboarding.form.paste.format.stream': 'a stream link with /live/, /movie/ or /series/',
  'onboarding.form.paste.format.message':
    'a message with lines such as Server, Username and Password',
  /** CHORE-SIZE-17: the part that reads a pasted text is still loading, or didn't load. */
  'onboarding.form.paste.reading': 'Reading the text…',
  'onboarding.form.paste.unread':
    'This text couldn’t be read, because part of Salon didn’t load. Check this device’s connection to the home server, then try again. If it keeps happening, reload the page.',
  'onboarding.form.paste.again': 'Try again',
  'onboarding.form.or': 'or fill in the fields',
  'onboarding.form.server': 'Server address',
  'onboarding.form.username': 'Username',
  'onboarding.form.password': 'Password',
  /** 05 §4.2: "Added http:// and removed the trailing /." */
  'onboarding.form.server.cleaned': (changes: readonly ServerChange[]) =>
    `${capital(list(changes.map((change) => CHANGE[change])))}.`,
  /** US-02 AC2: a link's credentials filled the empty fields. */
  'onboarding.form.server.filled': (fields: readonly LoginField[]) =>
    `The ${list(fields.map((field) => FIELD[field]))} ${fields.length > 1 ? 'were' : 'was'} filled in from it.`,
  /** US-02 AC3: kept as typed; providers answer over plain HTTP (ADR-0013). */
  'onboarding.form.server.https':
    'Kept as https://. Most providers answer on http:// only: if the check fails, try http://.',
  'onboarding.form.submit': 'Check account',
  'onboarding.form.checking': 'Checking the account…',
  /** US-02 AC4: the missing fields are named (05 §4.2 TV wireframe). */
  'onboarding.form.missing': (fields: readonly LoginField[]) =>
    `Fill in the ${list(fields.map((field) => FIELD[field]))} to check the account.`,
  'onboarding.form.required': 'Fill in this field.',
  'onboarding.form.server.invalid':
    'This doesn’t look like a server address. Type the one your provider gave you, with its port.',
  'onboarding.form.server.toolong':
    'This is too long for a server address. Type the address only, with its port.',
  'onboarding.form.invalid': 'This holds a character that can’t be part of it. Type it again.',
  'onboarding.form.toolong': 'This is too long: 256 characters at most.',

  /** 05 §4.2 S03: the check card, the form's second step. */
  'onboarding.card.title': 'Account check',
  /** The facts' accessible name. */
  'onboarding.card.facts': 'What the provider says about this account',
  'onboarding.card.trial': 'Trial',
  'onboarding.card.expires': 'Expires',
  /** "Tue 8 Dec, 21:40" (05 §7.6); the date carries its year when it isn't this one. */
  'onboarding.card.expires.at': (date: string, time: string) => `${date}, ${time}`,
  /** The countdown after the date (US-04 AC1): "in 23 h 41 min". */
  'onboarding.card.expires.in': (left: string) => `in ${left}`,
  'onboarding.card.expires.never': 'No expiry',
  /** OD-10: the number the account reports is a hint, never the limit. */
  'onboarding.card.screens': 'Screens',
  'onboarding.card.screens.value': (count: string) => `${count} at a time, as the account reports`,
  'onboarding.card.formats': 'Formats',
  'onboarding.card.server': 'Server',
  /** 05 P8: the user name partly hidden, "US•••". */
  'onboarding.card.user': 'User',
  'onboarding.card.nickname': 'Nickname',
  'onboarding.card.nickname.hint': 'The name Salon shows for this account.',
  'onboarding.card.nickname.missing': 'Give the account a nickname to save it.',
  'onboarding.card.save': 'Save account',
  'onboarding.card.save.send': 'Save and send to TV',
  'onboarding.card.saving': 'Saving the account…',
  /** US-04 AC6; 05 §4.14.2: live TV plays as HLS only in v0.1. */
  'onboarding.card.hls':
    'This account doesn’t allow the HLS format, so Live TV may not play in this version.',

  /** US-08, 05 §4.2 replace mode: the page's title, the nickname isolated. */
  'onboarding.replace.title': (name: string) => `Replace details for “${name}”`,
  /** While the account is read, and when it isn't saved any more. */
  'onboarding.replace.title.plain': 'Replace details',
  'onboarding.replace.lead.tv':
    'Type the new details from your provider. Press OK on a field to open the keyboard.',
  'onboarding.replace.lead':
    'Type the new details from your provider, or paste the link or message they sent you.',
  'onboarding.replace.loading': 'Opening the account…',
  /** 05 §4.15: why, then what to do. */
  'onboarding.replace.missing': 'This account isn’t saved on this device any more.',
  'onboarding.replace.missing.secondary': 'Go back to choose another account, or add one.',
  /** The toast after a Replace (05 §4.14.1: a confirmation). */
  'onboarding.replace.done': (name: string) => `Details replaced for “${name}”.`,
  /** 05 §5.4 "Replace “…”": the card's main button in a replace (US-08). */
  'onboarding.card.replace': (name: string) => `Replace “${name}”`,
  'onboarding.card.replacing': 'Replacing the details…',
  /** US-08 AC2: the same server keeps the library and the choices. */
  'onboarding.card.same': (name: string) =>
    `Same server: the favourites, progress and content languages of “${name}” stay.`,
  /** US-08 AC3, the warning on the card (05 §4.16's words). */
  'onboarding.card.other': (from: string) =>
    `Different server: favourites and progress from ${from} won’t match.`,
  /** The add form: the same server and user are saved already, so Replace, not a second copy. */
  'onboarding.card.known': (name: string) =>
    `This account is already saved as “${name}”. Replace updates its details instead of adding it twice.`,
  /** The add form: one saved for the same server has lost its login, so nobody can tell (AND-03b). */
  'onboarding.card.lost': (name: string) =>
    `“${name}” uses this server too, but its login was lost. Salon can’t tell whether it is this account.`,
  /** 05 §4.16 "Different server on replace": Save as a new account focused. */
  'onboarding.host.title': 'Different server',
  'onboarding.host.sentence': (from: string) => `Favourites and progress from ${from} won’t match.`,
  'onboarding.host.new': 'Save as a new account',
  'onboarding.host.anyway': 'Replace anyway',
};
