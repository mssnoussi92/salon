// What the app's page says when it can't start (AND-03; ADR-0021 §5): the app is too old, something
// failed, or this isn't the app at all. An empty page on a TV looks like a broken one.
//
// Plain elements with the kit's classes, and no screen of the kit: there is no focus engine, no language
// choice and no account yet, and what failed may be one of them. At most one key, focused from the start,
// so a remote needs OK alone. Back is the app's: with no screen, it leaves.
import type { UiMode } from '@salon/core/ports';
import { FOCUS_RING_CLASSES, INTERACTION_CLASSES } from '@salon/ui';
import type { Browser } from '../app.ts';
import './start-failure.css';

/** `update`: no protocol in common. `elsewhere`: the page was opened outside the app. */
export type StartFailure = 'update' | 'failed' | 'elsewhere';

interface Words {
  readonly title: string;
  readonly sentence: string;
  readonly key?: string;
}

/** Here, not in packages/ui: the web's catalogues don't carry them. */
const WORDS: Readonly<Record<'en' | 'fr', Readonly<Record<StartFailure, Words>>>> = {
  en: {
    update: {
      title: 'Salon needs an update',
      sentence: 'Install the latest Salon app on this device, then open it again.',
      key: 'Close Salon',
    },
    failed: {
      title: 'Salon can’t start',
      sentence: 'Try again. If that doesn’t help, restart this device.',
      key: 'Try again',
    },
    elsewhere: {
      title: 'Open the Salon app',
      sentence: 'This page works only inside the app. Open Salon from this device’s apps.',
    },
  },
  fr: {
    update: {
      title: 'Salon doit être mis à jour',
      sentence:
        'Installez la dernière version de l’application Salon sur cet appareil, puis rouvrez-la.',
      key: 'Fermer Salon',
    },
    failed: {
      title: 'Salon ne peut pas démarrer',
      sentence: 'Réessayez. Si cela ne suffit pas, redémarrez cet appareil.',
      key: 'Réessayer',
    },
    elsewhere: {
      title: 'Ouvrez l’application Salon',
      sentence:
        'Cette page ne fonctionne que dans l’application. Ouvrez Salon depuis les applications de cet appareil.',
    },
  },
};

export interface StartFailureOptions {
  /** What the app said of the device. Absent before `hello.ok`: a finger says touch, else a TV. */
  readonly ui?: UiMode | undefined;
  /** Its key, if it has one. */
  readonly onPress?: () => void;
}

export function showStartFailure(
  { document, navigator, window }: Browser,
  what: StartFailure,
  { ui, onPress = () => undefined }: StartFailureOptions = {},
): void {
  const app = document.getElementById('app');
  if (app === null) return;
  const language = navigator.language.startsWith('fr') ? 'fr' : 'en';
  const { title, sentence, key } = WORDS[language][what];
  const root = document.documentElement;
  root.lang = language;
  root.dir = 'ltr';
  // UNVERIFIED on a TV: that its WebView has no coarse pointer. Wrong, the words are smaller.
  root.dataset['ui'] = ui ?? (window.matchMedia('(pointer: coarse)').matches ? 'touch' : 'tv');
  root.dataset['lamp'] = 'faint';

  const add = (parent: Element, tag: string, name: string, text = ''): HTMLElement => {
    const element = document.createElement(tag);
    element.className = name;
    element.textContent = text;
    parent.append(element);
    return element;
  };
  // Not `replaceChildren`: WebView 83 doesn't have it.
  app.textContent = '';
  const wall = add(app, 'main', 'startFailure');
  wall.setAttribute('role', 'alert');
  add(wall, 'h1', 'startFailureTitle', title);
  add(wall, 'p', 'startFailureSentence', sentence);
  if (key === undefined) return;
  const button = add(
    wall,
    'button',
    `startFailureKey ${FOCUS_RING_CLASSES.ring} ${FOCUS_RING_CLASSES.fill} ${INTERACTION_CLASSES.control} is-focused`,
    key,
  );
  button.addEventListener('click', onPress);
  button.focus();
}
