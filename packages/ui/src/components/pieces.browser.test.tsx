// The new look's font and pieces in a real Chromium with the real stylesheets and the real font files
// (UI-13a a2, a6; 05 §2.4, §2.15, §2.16, §7.6). The font: a clock's digits are all as wide, the narrow
// space of French has its width, the Arabic file waits for an Arabic letter. The pieces, on the TV and
// on a phone, with a long French title and a long Arabic one: no words outside their piece, none over
// others. happy-dom lays nothing out: pieces.test.tsx checks the contents. Placeholders only.
import type { ComponentChildren, VNode } from 'preact';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import baseCss from '../styles/base.css?raw';
import focusRingCss from '../styles/focus-ring.css?raw';
import fontsCss from '../styles/fonts.css?raw';
import { UTILITY_CLASSES } from '../styles/index.ts';
import statesCss from '../styles/states.css?raw';
import tokensCss from '../styles/tokens.css?raw';
import { Button, ToggleButton } from './button.tsx';
import { ChannelTile, PosterCard, SectionTile } from './cards.tsx';
import { OptionsMenu, Select, Switch, Tab } from './choice.tsx';
import { EndsAt } from './ends-at.tsx';
import { Banner, ErrorPanel } from './feedback.tsx';
import {
  AccountRow,
  CategoryRow,
  ChannelRow,
  CheckRow,
  EpisodeRow,
  OrderRow,
  SettingsRow,
} from './rows.tsx';
import { kit, unmountKits } from './test-support.tsx';
import { Thread } from './thread.tsx';

/** The face a script's file gives; undefined before the stylesheet is there. */
const face = (script: 'latin' | 'arabic'): FontFace | undefined =>
  [...document.fonts].find(
    (each) =>
      each.family === 'Salon' && each.unicodeRange.includes('U+20-7E') === (script === 'latin'),
  );

beforeAll(async () => {
  const latin = new URL('../styles/fonts/salon-latin.woff2', import.meta.url).href;
  const arabic = new URL('../styles/fonts/salon-arabic.woff2', import.meta.url).href;
  const global = document.createElement('style');
  global.textContent = [
    tokensCss,
    fontsCss
      .replace('./fonts/salon-latin.woff2', latin)
      .replace('./fonts/salon-arabic.woff2', arabic),
    baseCss,
    focusRingCss,
    statesCss,
  ].join('\n');
  document.head.prepend(global);
  await face('latin')?.load();
});
afterEach(() => {
  unmountKits();
  document.documentElement.removeAttribute('data-ui');
});

const box = (element: Element): DOMRect => element.getBoundingClientRect();
const frames = async (): Promise<void> => {
  await document.fonts.ready;
  for (let i = 0; i < 2; i++) await new Promise((resolve) => requestAnimationFrame(resolve));
};

/** The width of `text`, in the app's font at 100 px. */
function width(text: string, weight: number, family = 'var(--font-family-base)'): number {
  const span = document.createElement('span');
  span.className = UTILITY_CLASSES.tabularNums;
  Object.assign(span.style, {
    position: 'absolute',
    whiteSpace: 'pre',
    fontFamily: family,
    fontSize: '100px',
    fontWeight: String(weight),
  });
  span.textContent = text;
  document.body.append(span);
  const measured = box(span).width;
  span.remove();
  return measured;
}

describe('the font (05 §2.4)', () => {
  // First: nothing Arabic has been on the page yet.
  it('the Arabic file comes with the first Arabic letter, not before', async () => {
    const k = kit('fr');
    k.show(<p>Séries, films, « direct » : 21 h 30</p>);
    await frames();
    expect(face('latin')?.status).toBe('loaded');
    expect(face('arabic')?.status).toBe('unloaded');
    k.show(<p>أخبار مثال</p>);
    await frames();
    expect(face('arabic')?.status).toBe('loaded');
  });

  it.each([400, 600])(
    'at %i a clock and a countdown stand still: every digit is as wide',
    (weight) => {
      const widths = [...'0123456789'].map((digit) => width(digit.repeat(8), weight));
      expect(widths[0]).toBeGreaterThan(0);
      for (const each of widths) expect(each).toBeCloseTo(widths[0] ?? 0, 3);
      expect(width('11:11', weight)).toBeCloseTo(width('20:08', weight), 3);
    },
  );

  it('is the font that draws, and has French’s narrow space: a fifth of an em', () => {
    // The same width whatever stands behind it: no other font was asked.
    for (const text of ['Éà ç « œ » – €', '21\u202f:']) {
      const [serif, mono] = ['serif', 'monospace'].map((other) =>
        width(text, 400, `Salon, ${other}`),
      );
      expect(serif).toBeCloseTo(mono ?? 0, 3);
    }
    const space = width('a\u202fb', 400) - width('ab', 400);
    expect(Math.abs(space - 20)).toBeLessThan(3);
  });
});

const FRENCH =
  'Les Extraordinaires Aventures d’une Famille Presque Ordinaire : le Retour du Gardien de Phare';
const ARABIC = 'حكاية العائلة الطويلة جدا والبيت القديم على شاطئ البحر في آخر أيام الصيف';

const none = (): void => undefined;
const control = { ref: none };
const DAY = 86_400_000;

/** Every piece of 05 §2.16 that holds words, in a box of the width a screen gives it. */
const PIECES: readonly (readonly [
  string,
  { readonly tv: number; readonly touch: number },
  (title: string, mode: 'tv' | 'touch') => ComponentChildren,
])[] = [
  [
    'a poster card, no poster',
    { tv: 206, touch: 120 },
    (title) => <PosterCard control={control} title={title} year="2021" />,
  ],
  [
    'a poster card begun, no poster, two chips and the tick',
    { tv: 206, touch: 120 },
    (title) => (
      <PosterCard
        control={control}
        title={title}
        year="2021"
        subLabel="S12E104 · il reste 1 h 52 min"
        progress={0.4}
        chips={['FR', 'SUB']}
        watched
      />
    ),
  ],
  [
    'a channel’s plate',
    { tv: 296, touch: 120 },
    (title) => <ChannelTile control={control} name={title} />,
  ],
  [
    'a section’s tile',
    { tv: 296, touch: 180 },
    () => <SectionTile id="section" icon="live-tv" label="TV en direct" onSelect={none} />,
  ],
  [
    'a key',
    { tv: 700, touch: 380 },
    () => (
      <Button
        id="key"
        label="Supprimer tous les comptes de cet appareil"
        icon="trash"
        onPress={none}
      />
    ),
  ],
  [
    'the main key',
    { tv: 700, touch: 380 },
    () => (
      <Button
        id="main"
        variant="primary"
        label="Reprendre S12E104 à 1:42:10"
        icon="play"
        onPress={none}
      />
    ),
  ],
  [
    'the favourite key',
    { tv: 400, touch: 200 },
    () => (
      <ToggleButton id="fav" label="Favori" icon="star" iconOn="star-filled" on onToggle={none} />
    ),
  ],
  [
    'a channel’s row',
    { tv: 1000, touch: 380 },
    (title) => (
      <ChannelRow
        control={control}
        star={control}
        number="1024"
        name={title}
        programme={title}
        sources={{ count: '2 sources', also: '' }}
        favourite
      />
    ),
  ],
  [
    'a category’s row',
    { tv: 300, touch: 380 },
    (title) => <CategoryRow control={control} name={title} icon="star-filled" selected />,
  ],
  [
    'an episode’s row',
    { tv: 1388, touch: 380 },
    (title) => (
      <EpisodeRow
        control={control}
        title={title}
        duration="1 h 52 min"
        plot={`${title} ${title}`}
        progress={0.5}
        progressText="24:00 sur 48:00"
      />
    ),
  ],
  [
    'a language’s row',
    { tv: 900, touch: 380 },
    (title) => (
      <CheckRow control={control} name={title} ticked chips={['FR']} changed onToggle={none} />
    ),
  ],
  [
    'an account’s row',
    { tv: 1388, touch: 380 },
    (title, mode) => (
      <AccountRow
        control={control}
        nickname={title}
        host="http://pro•••:8080"
        status={{ kind: 'success', icon: 'check', text: 'Actif' }}
        expiry="Expire le ven. 8 janv. à 01:00"
        inUse
        stacked={mode === 'touch'}
      />
    ),
  ],
  [
    'a setting',
    { tv: 1000, touch: 380 },
    () => (
      <SettingsRow
        id="setting"
        label="Langue de l’interface"
        value="Automatique (Français)"
        detail="12 sur 20 catégories affichées"
        onSelect={none}
      />
    ),
  ],
  [
    'a switch',
    { tv: 700, touch: 380 },
    () => <Switch id="switch" label="Afficher les catégories pour adultes" on onToggle={none} />,
  ],
  [
    'a language to order',
    { tv: 1100, touch: 380 },
    () => (
      <OrderRow id="order" position={2} label="Français" first={false} last={false} onMove={none} />
    ),
  ],
  [
    'a tab',
    { tv: 400, touch: 200 },
    () => <Tab id="tab" label="TV en direct" icon="live-tv" selected onSelect={none} />,
  ],
  [
    'a choice',
    { tv: 700, touch: 380 },
    (title) => <Select id="select" label="Catégorie" value={title} truncate onOpen={none} />,
  ],
  [
    'a menu',
    { tv: 700, touch: 380 },
    () => (
      <OptionsMenu
        id="menu"
        title="Sous-titres"
        options={[
          { key: 'a', label: 'Français', note: '(automatique)' },
          { key: 'b', label: 'Désactivés' },
        ]}
        chosen="a"
        onChoose={none}
      />
    ),
  ],
  [
    'a failure',
    { tv: 900, touch: 380 },
    () => (
      <ErrorPanel
        id="error"
        title="Cette vidéo ne démarre pas"
        sentence="Le flux n’a pas démarré. Il est peut-être en panne chez le fournisseur."
        actions={[{ id: 'retry', label: 'Réessayer', onPress: none }]}
      />
    ),
  ],
  [
    'a banner',
    { tv: 1700, touch: 380 },
    () => (
      <Banner
        id="banner"
        kind="warning"
        text="Votre abonnement expire dans 3 jours, le ven. 8 janv. à 01:00."
        onDismiss={none}
      />
    ),
  ],
  ['the hour it ends', { tv: 300, touch: 120 }, () => <EndsAt endsAt={40 * DAY} />],
];

/** The part of a box that its scrolling or cutting ancestors, up to `root`, let show. */
function shown(rect: DOMRect, from: Element | null, root: Element): DOMRect {
  let { left, top, right, bottom } = rect;
  for (let at = from; at !== null && at !== root.parentElement; at = at.parentElement) {
    if (getComputedStyle(at).overflowX === 'visible') continue;
    const cut = box(at);
    left = Math.max(left, cut.left);
    top = Math.max(top, cut.top);
    right = Math.min(right, cut.right);
    bottom = Math.min(bottom, cut.bottom);
  }
  return new DOMRect(left, top, Math.max(0, right - left), Math.max(0, bottom - top));
}

/** Every line of words the piece shows, screen readers' own words left out, and the text it is of. */
function lines(root: Element): (readonly [string, DOMRect, Node])[] {
  const found: (readonly [string, DOMRect, Node])[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const words = node.textContent?.trim() ?? '';
    if (words === '') continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    for (const rect of range.getClientRects()) {
      const seen = shown(rect, node.parentElement, root);
      if (seen.width > 2 && seen.height > 2) found.push([words.slice(0, 40), seen, node]);
    }
  }
  return found;
}

const MODES = { tv: [1920, 1080], touch: [412, 915] } as const;

describe.each(['tv', 'touch'] as const)('the pieces, %s (05 §2.16, §7.6)', (mode) => {
  const piece = async (node: VNode | ComponentChildren, inline: number): Promise<HTMLElement> => {
    const [inlineSize, blockSize] = MODES[mode];
    await page.viewport(inlineSize, blockSize);
    document.documentElement.setAttribute('data-ui', mode);
    const k = kit('fr');
    k.show(
      <div data-piece="" style={{ inlineSize: `${String(inline)}px`, marginBlockStart: '40px' }}>
        {node}
      </div>,
    );
    await frames();
    const root = k.host.querySelector<HTMLElement>('[data-piece]');
    if (root === null) throw new Error('no piece');
    return root;
  };

  it.each(PIECES)(
    '%s: words inside, none over others, in both scripts',
    async (_name, size, draw) => {
      for (const title of [FRENCH, ARABIC]) {
        const root = await piece(draw(title, mode), size[mode]);
        const [edge, words] = [box(root), lines(root)];
        expect(words.length).toBeGreaterThan(0);
        for (const [text, rect] of words) {
          expect(rect.left, text).toBeGreaterThanOrEqual(edge.left - 1);
          expect(rect.right, text).toBeLessThanOrEqual(edge.right + 1);
          expect(rect.bottom, text).toBeLessThanOrEqual(edge.bottom + 1);
        }
        words.forEach(([text, a, node], i) => {
          for (const [other, b, from] of words.slice(i + 1)) {
            // A line that is cut has two boxes: what it would be, and what it is with its ellipsis.
            if (from === node) continue;
            const across = Math.min(a.right, b.right) - Math.max(a.left, b.left);
            const down = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
            // Letters' boxes are taller than their lines: a quarter may meet.
            expect(
              across > 1 && down > Math.min(a.height, b.height) / 4,
              `${text} | ${other}`,
            ).toBe(false);
          }
        });
        unmountKits();
      }
    },
  );

  it('a thread is a line of its size, its dot at the place reached, inside both ends', async () => {
    for (const [at, size] of [
      [0, 'small'],
      [0.5, 'card'],
      [1, 'player'],
    ] as const) {
      const root = await piece(<Thread at={at} size={size} />, 200);
      const thread = root.querySelector('[dir="ltr"]');
      const [line, done, dot] = [thread, thread?.firstElementChild, thread?.lastElementChild].map(
        (each) => box(each ?? root),
      );
      if (line === undefined || done === undefined || dot === undefined)
        throw new Error('no thread');
      expect(dot.width).toBeCloseTo(dot.height, 1);
      expect(dot.left - line.left).toBeCloseTo((200 - dot.width) * at, 1);
      expect(done.right).toBeCloseTo(dot.left + dot.width / 2, 1);
      expect(done.height).toBeLessThan(dot.height);
      unmountKits();
    }
  });
});

describe('the words under a phone’s poster (05 §4.7)', () => {
  const PICTURE = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

  it('the year is whole or goes with the title’s last word, and starts a line without an indent', async () => {
    await page.viewport(344, 882);
    document.documentElement.setAttribute('data-ui', 'touch');
    /** For each title: what a line shows of its year, how far in it starts, and if it stands alone. */
    const years: { title: string; cut: number; indent: number; alone: boolean }[] = [];
    for (const title of ['Voyage', 'Les Lanternes', 'Une nuit d’exemple', 'Example Film', FRENCH]) {
      const k = kit('fr');
      k.show(
        <div data-piece="" style={{ inlineSize: '99px' }}>
          <PosterCard control={control} title={title} year="2021" art={PICTURE} />
        </div>,
      );
      await frames();
      const root = k.host.querySelector('[data-piece]') ?? k.host;
      const seen = lines(root);
      for (const [words, rect, node] of seen) {
        if (words !== '2021') continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        years.push({
          title,
          cut: range.getBoundingClientRect().width - rect.width,
          indent: rect.left - box(root).left,
          alone: seen.filter(([, other]) => Math.abs(other.top - rect.top) < 2).length === 1,
        });
      }
      unmountKits();
    }
    for (const { title, cut, indent, alone } of years) {
      expect(cut, title).toBeCloseTo(0, 1);
      expect(indent < 1, title).toBe(alone);
    }
    expect(years.map(({ title, alone }) => [title, alone])).toEqual([
      ['Voyage', false],
      ['Les Lanternes', true],
      ['Example Film', true],
    ]);
  });
});
