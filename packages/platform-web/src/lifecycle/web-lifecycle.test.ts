// The web Lifecycle adapter (PLY-01e; 03 §3.4.7; US-47 AC1) in a real Chromium, on the real
// document and window: the browser's own `visibilitychange`, `pagehide`, `pageshow`, `freeze`,
// `resume`, `online` and `offline` events, with `visibilityState` overridden (./test-support.ts
// says why). The release that follows is shown with the real controller and engines in
// ../engines/controller-html5.test.ts and controller-hlsjs.test.ts.
import type { LifecycleEvent, LogFields, Logger } from '@salon/core/ports';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { pageVisibility, type PageVisibility } from './test-support.ts';
import { createWebLifecycle, type WebLifecycle } from './web-lifecycle.ts';

interface Logged {
  readonly level: string;
  readonly message: string;
  readonly fields?: LogFields;
}

const EVENTS: readonly LifecycleEvent[] = ['hidden', 'visible', 'frozen', 'resumed'];

let page: PageVisibility;
let lifecycle: WebLifecycle;
let seen: string[];
let logged: Logged[];

function logger(): Logger {
  const at =
    (level: string) =>
    (message: string, fields?: LogFields): void => {
      logged.push(fields === undefined ? { level, message } : { level, message, fields });
    };
  return { debug: at('debug'), info: at('info'), warn: at('warn'), error: at('error') };
}

function start(): WebLifecycle {
  const made = createWebLifecycle({ document, window, navigator, log: logger() });
  for (const event of EVENTS) made.on(event, () => seen.push(event));
  return made;
}

beforeEach(() => {
  seen = [];
  logged = [];
  page = pageVisibility();
  page.set('visible');
  lifecycle = start();
});

afterEach(() => {
  lifecycle.dispose();
  page.restore();
});

describe('hidden and visible (US-47 AC1)', () => {
  it('a hidden page fires hidden once, inside the browser’s event; visible again fires visible', () => {
    page.hide();
    // Synchronously: the controller's release starts before the event handler returns (G6).
    expect(seen).toEqual(['hidden']);
    page.hide();
    expect(seen).toEqual(['hidden']);
    page.show();
    page.show();
    expect(seen).toEqual(['hidden', 'visible']);
    expect(logged).toEqual([
      { level: 'info', message: 'lifecycle: hidden', fields: { via: 'visibilitychange' } },
      { level: 'info', message: 'lifecycle: visible', fields: { via: 'visibilitychange' } },
    ]);
  });

  it('pagehide hides the page when no visibilitychange came first; one after it adds nothing', () => {
    page.pagehide();
    expect(seen).toEqual(['hidden']);
    page.hide();
    page.pagehide(true);
    expect(seen).toEqual(['hidden']);
    expect(logged.map((l) => l.fields)).toEqual([{ via: 'pagehide' }]);
  });

  it('a page back from the back/forward cache shows again; the first load’s pageshow changes nothing', () => {
    page.pageshow(false);
    expect(seen).toEqual([]);
    page.pagehide(true);
    page.pageshow(true);
    expect(seen).toEqual(['hidden', 'visible']);
    expect(logged.map((l) => l.fields)).toEqual([{ via: 'pagehide' }, { via: 'pageshow' }]);
  });

  it('a pageshow while the document still says hidden waits for its visibilitychange', () => {
    page.hide();
    page.set('hidden');
    page.pageshow(true);
    expect(seen).toEqual(['hidden']);
    page.show();
    expect(seen).toEqual(['hidden', 'visible']);
  });

  it('a page that loads hidden fires no hidden, and visible when it is shown', () => {
    lifecycle.dispose();
    seen = [];
    page.set('hidden');
    lifecycle = start();
    page.hide();
    expect(seen).toEqual([]);
    page.show();
    expect(seen).toEqual(['visible']);
  });
});

describe('frozen and resumed (Page Lifecycle)', () => {
  it('freeze and resume fire frozen and resumed', () => {
    page.dispatch('freeze');
    page.dispatch('resume');
    expect(seen).toEqual(['frozen', 'resumed']);
    expect(logged.map((l) => [l.message, l.fields])).toEqual([
      ['lifecycle: frozen', { via: 'freeze' }],
      ['lifecycle: resumed', { via: 'resume' }],
    ]);
  });
});

describe('online (03 §3.5, §6.3)', () => {
  it('starts from navigator.onLine and follows the online and offline events', () => {
    expect(lifecycle.online.get()).toBe(navigator.onLine);
    window.dispatchEvent(new Event('offline'));
    expect(lifecycle.online.get()).toBe(false);
    window.dispatchEvent(new Event('online'));
    expect(lifecycle.online.get()).toBe(true);
    expect(seen).toEqual([]);
  });
});

describe('listeners', () => {
  it('one that throws doesn’t stop the next, and is logged without detail', () => {
    lifecycle.on('hidden', () => {
      throw new Error('a listener bug');
    });
    lifecycle.on('hidden', () => seen.push('after'));
    page.hide();
    expect(seen).toEqual(['hidden', 'after']);
    expect(logged).toContainEqual({
      level: 'error',
      message: 'lifecycle: a listener failed',
      fields: { event: 'hidden' },
    });
  });

  it('one may leave during the event without disturbing the others', () => {
    const leave = lifecycle.on('hidden', () => {
      seen.push('leaving');
      leave();
    });
    lifecycle.on('hidden', () => seen.push('stays'));
    page.hide();
    page.show();
    page.hide();
    expect(seen).toEqual(['hidden', 'leaving', 'stays', 'visible', 'hidden', 'stays']);
  });

  it('dispose removes the browser listeners and every subscriber', () => {
    const online = lifecycle.online.get();
    lifecycle.dispose();
    page.hide();
    page.pagehide();
    page.dispatch('freeze');
    window.dispatchEvent(new Event(online ? 'offline' : 'online'));
    expect(seen).toEqual([]);
    expect(lifecycle.online.get()).toBe(online);
    expect(logged).toEqual([]);
  });
});
