// AND-00 (never merged): the measuring app's eyes and hands inside Salon's page. It is added to the
// production build's index.html before Salon starts. It says where the focus is, signs in to the
// app's own mock provider (USER / PASS on the loopback) and opens the two large categories.
// The clock is the app's: this file never measures a time, but for the moments when the page itself
// stands still (part 6, `beat`).
(() => {
  'use strict';
  const app = window.SalonMeasure;
  if (app === undefined) return;
  const say = (message) => app.postMessage(JSON.stringify(message));
  // Part 3's lighter look and part 4's: one sheet more, and nothing else (measure-light.css and
  // measure-flat.css).
  const less = new URLSearchParams(location.search).get('measure');
  if (less === 'light' || less === 'flat') {
    const sheet = document.createElement('link');
    sheet.rel = 'stylesheet';
    sheet.href = `/measure-${less}.css`;
    document.head.append(sheet);
  }
  // Part 6: the same page whose pictures never come. Nothing is asked for, decoded or drawn.
  if (less === 'nopics') {
    Object.defineProperty(HTMLImageElement.prototype, 'src', {
      get: () => '',
      set: () => undefined,
    });
  }
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  /** The nodes of Salon's focus engine whose name ends with `suffix` (`s2/rail` for `/rail`). */
  const node = (suffix) =>
    Array.from(document.querySelectorAll('[data-focus-id]')).find((element) =>
      element.getAttribute('data-focus-id').endsWith(suffix),
    );

  /** Waits until `look` gives something: 20 s at most, for a slow TV. */
  const until = async (look, what) => {
    for (let tries = 0; tries < 400; tries += 1) {
      const found = look();
      if (found !== undefined && found !== null && found !== false) return found;
      await wait(50);
    }
    throw new Error(`waited too long for ${what}`);
  };

  const where = () => {
    const at = document.activeElement;
    const owner = at === null ? null : at.closest('[data-focus-id]');
    if (owner === null) return null;
    const tile = at.closest('[data-focus-index]');
    return {
      id: owner.getAttribute('data-focus-id'),
      index: tile === null ? -1 : Number(tile.getAttribute('data-focus-index')),
    };
  };

  // Every change of the focus is told once, right after the change and before it is drawn: the app
  // then waits for the frame that shows it. A recycled tile changes its index and keeps the focus,
  // so the attribute is watched too.
  let last = '';
  const look = () => {
    const now = where();
    if (now === null) return;
    const key = `${now.id} ${String(now.index)}`;
    if (key === last) return;
    last = key;
    say({ what: 'focus', id: now.id, index: now.index, at: location.hash });
  };
  document.addEventListener('focusin', look);
  new MutationObserver(look).observe(document, {
    subtree: true,
    attributes: true,
    attributeFilter: ['data-focus-index'],
  });

  // How a held key reaches the page: Android counts its repeats, the web view may not say so.
  const keys = { down: 0, repeat: 0, up: 0 };
  const count = (event) => {
    if (!event.key.startsWith('Arrow')) return;
    keys[event.type === 'keyup' ? 'up' : event.repeat ? 'repeat' : 'down'] += 1;
  };
  document.addEventListener('keydown', count, true);
  document.addEventListener('keyup', count, true);

  /**
   * Ten beats a second on the page's own thread, and on another one of its process: a beat that comes
   * more than 200 ms late is told, with the wall's clock, as the app tells its own. And each task of more
   * than 200 ms: a page that is late without one was not at work, it was kept waiting.
   */
  const beat = () => {
    const every = 100;
    let before = performance.now();
    setInterval(() => {
      const now = performance.now();
      const ms = Math.round(now - before - every);
      if (ms > 200) say({ what: 'late', where: 'page', ms, at: Date.now() });
      before = now;
    }, every);
    const worker = new Worker('/measure-beat.js');
    worker.onmessage = ({ data }) => say({ what: 'late', where: 'worker', ...data });
    if (typeof PerformanceObserver === 'function') {
      new PerformanceObserver((list) => {
        for (const task of list.getEntries()) {
          if (task.duration < 200) continue;
          const at = Math.round(performance.timeOrigin + task.startTime + task.duration);
          say({ what: 'late', where: 'task', ms: Math.round(task.duration), at });
        }
      }).observe({ entryTypes: ['longtask'] });
    }
    return 'beating';
  };

  const type = (name, value) => {
    const field = node(`/${name}`);
    const input = field.matches('input') ? field : field.querySelector('input');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const press = async (suffix) => {
    const button = await until(
      () => node(suffix) && !node(suffix).disabled && node(suffix),
      `the button ${suffix}`,
    );
    button.click();
  };

  const does = {
    where: () => Promise.resolve(where()),
    watch: () => Promise.resolve(window.SalonCosts.watch()),
    costs: () => Promise.resolve(window.SalonCosts.read()),
    beat: () => Promise.resolve(beat()),
    flags: () => Promise.resolve({ ...keys }),

    /** Welcome, the form, the account's check, the languages, Home. */
    signIn: async ({ server, user, pass }) => {
      await until(() => node('/add') || node('header/tabs'), 'the first screen');
      if (node('header/tabs') !== undefined) return 'already signed in';
      await press('/add');
      await until(() => node('/server'), 'the form');
      type('server', server);
      type('username', user);
      type('password', pass);
      await wait(200);
      await press('/submit');
      await until(() => node('/check-actions'), 'the account check');
      await press('/save');
      await until(() => location.hash.startsWith('#/languages'), 'the languages');
      await until(() => node('/choice'), 'the choice of languages');
      await wait(1000);
      await press('/save');
      await until(() => location.hash.startsWith('#/home'), 'Home');
      return 'signed in';
    },

    /** A tab of the header, then a category of its rail by name, until its list has tiles. */
    open: async ({ tab, category, name }) => {
      await until(() => node('header/tabs'), 'the header');
      await press(`header/tab.${tab}`);
      const row = await until(
        () =>
          Array.from(document.querySelectorAll('[data-focus-id$="/rail"] [data-focus-index]')).find(
            (tile) => tile.textContent.includes(name),
          ),
        'the category',
      );
      row.click();
      const list = tab === 'live' ? `/channels-${category}` : `/grid-${category}-`;
      await until(
        () => document.querySelector(`[data-focus-id*="${list}"] [data-focus-index]`),
        'the list',
      );
      // UI-21's stage: without it Salon draws its former screens, which must not be taken for it.
      if (new URLSearchParams(location.search).get('stage') === 'on')
        await until(() => document.querySelector("[data-stage='behind']"), "the TV's stage");
      return list;
    },

    /** Row 8 of the brief, from a worker of our own page. */
    checks: ({ mock }) =>
      new Promise((resolve, reject) => {
        const worker = new Worker('/measure-worker.js');
        worker.onerror = () => reject(new Error('the worker did not start'));
        worker.onmessage = (event) => {
          worker.terminate();
          resolve(event.data);
        };
        worker.postMessage({ mock });
      }),
  };

  app.onmessage = (event) => {
    const { id, act, ...rest } = JSON.parse(event.data);
    does[act](rest).then(
      (value) => say({ what: 'done', id, value }),
      (error) => say({ what: 'failed', id, value: String(error && error.message) }),
    );
  };

  document.addEventListener('securitypolicyviolation', (event) => {
    say({ what: 'csp', value: event.effectiveDirective });
  });
  say({ what: 'hello', agent: navigator.userAgent, width: innerWidth, ratio: devicePixelRatio });
})();
