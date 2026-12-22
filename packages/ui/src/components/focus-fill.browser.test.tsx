// The TV's white focus fill in a real Chromium with the real stylesheets (CHORE-PLAYER-15; 05 §2.8,
// A11Y-05): every word of the kit's rows, tabs and selects reads on it, 4.5:1 at the least. The
// greys of secondary and tertiary words are made for the dark page: a switch's "On" and a row's
// "Changed by you" had 1.9:1 and 2.9:1. Placeholders only.
import { afterEach, beforeAll, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import baseCss from '../styles/base.css?raw';
import focusRingCss from '../styles/focus-ring.css?raw';
import statesCss from '../styles/states.css?raw';
import tokensCss from '../styles/tokens.css?raw';
import { FOCUS_RING_CLASSES } from '../styles/index.ts';
import { OptionsMenu, SegmentedTabs, Select, Switch } from './choice.tsx';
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

beforeAll(() => {
  // The global stylesheet ahead of the CSS Modules, as the composition root has it.
  const global = document.createElement('style');
  global.textContent = [tokensCss, baseCss, focusRingCss, statesCss].join('\n');
  document.head.prepend(global);
});
afterEach(() => {
  unmountKits();
  document.documentElement.removeAttribute('data-ui');
});

const channels = (color: string): number[] => (color.match(/[\d.]+/g) ?? []).map(Number);
const opaque = (color: string): boolean => (channels(color)[3] ?? 1) > 0;

/** WCAG 2.x relative luminance of an opaque `rgb()` colour. */
function luminance(color: string): number {
  const [r = 0, g = 0, b = 0] = channels(color)
    .slice(0, 3)
    .map((value) => value / 255)
    .map((value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** The words drawn in `control`, with the contrast each has on what is painted behind it. */
function contrasts(control: Element): (readonly [string, number])[] {
  const found: (readonly [string, number])[] = [];
  const walker = document.createTreeWalker(control, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const words = node.textContent?.trim() ?? '';
    const drawn = node.parentElement;
    if (words === '' || drawn === null || drawn.getBoundingClientRect().width <= 1) continue;
    let behind: Element | null = drawn;
    while (behind !== null && !opaque(getComputedStyle(behind).backgroundColor)) {
      behind = behind.parentElement;
    }
    if (behind === null) throw new Error(`nothing behind ${words}`);
    const a = luminance(getComputedStyle(drawn).color);
    const b = luminance(getComputedStyle(behind).backgroundColor);
    found.push([words, (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)]);
  }
  return found;
}

const none = (): void => undefined;
const control = { ref: none };

it('every word on the fill has 4.5:1', async () => {
  await page.viewport(1920, 1080);
  document.documentElement.setAttribute('data-ui', 'tv');
  const k = kit('en');
  k.show(
    <>
      <Switch id="on" label="Français" on onToggle={none} />
      <Switch id="off" label="English" on={false} onToggle={none} />
      <CheckRow
        control={control}
        name="FR | Example"
        ticked
        chips={['FR']}
        changed
        onToggle={none}
      />
      <SettingsRow id="row" label="Content" value="Automatic" detail="12 of 20" onSelect={none} />
      <SegmentedTabs
        id="tabs"
        label="Sections"
        segments={[
          { id: 'live', label: 'Live TV', count: { shown: 3, total: 9 } },
          { id: 'films', label: 'Movies', count: 12 },
        ]}
        selected="live"
        onSelect={none}
      />
      <Select id="sort" label="Sort" value="Provider order" onOpen={none} />
      <OptionsMenu
        id="menu"
        title="Audio"
        options={[
          { key: 'a', label: 'Français', note: '(automatic)' },
          { key: 'b', label: 'English' },
        ]}
        chosen="a"
        onChoose={none}
      />
      <ChannelRow
        control={control}
        star={control}
        number="101"
        name="Example Channel"
        programme="Example Programme"
        sources={{ count: '2 sources', also: ', also on Backup' }}
        favourite={false}
      />
      <EpisodeRow
        control={control}
        title="1. Example"
        duration="48 min"
        plot="An example plot."
        progress={0.5}
        progressText="24:00 of 48:00"
      />
      <CategoryRow control={control} name="Example" selected />
      <AccountRow
        control={control}
        nickname="Backup"
        host="http://pro•••:8080"
        status={{ kind: 'success', icon: 'check', text: 'Active' }}
        expiry="No expiry"
        note="Couldn’t check just now"
        inUse
      />
      <OrderRow id="order" position={1} label="Français" first last={false} onMove={none} />
    </>,
  );
  const fill = [...k.host.querySelectorAll(`.${FOCUS_RING_CLASSES.fill}`)];
  expect(fill.length).toBeGreaterThanOrEqual(12);
  for (const each of fill) each.classList.add('is-focused');
  const all = fill
    // "Already first": disabled words are dimmed everywhere (05 §2.8).
    .filter((each) => each.getAttribute('aria-disabled') !== 'true')
    .flatMap(contrasts);
  expect(all.map(([words]) => words)).toEqual(
    expect.arrayContaining(['On', 'Off', 'Changed by you', 'Automatic', '3/9', '101', '2 sources']),
  );
  expect(all.filter(([, contrast]) => contrast < 4.5)).toEqual([]);
});
