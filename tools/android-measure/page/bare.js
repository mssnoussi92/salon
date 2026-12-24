// AND-00 (never merged): the floor. The same list of channels and the same wall of films as Salon's
// page, with nothing of Salon in them: no framework, no focus engine, no components. It is as cheap
// as a page can be on a television, so that no real one can be faster:
// - the rows are recycled, and each one is a layer that is painted once, when it is filled;
// - the focus is one empty frame above them: a move shifts two layers and repaints nothing;
// - what isn't the focus (the row that comes next, the words about the item) waits for the frame
//   after; pictures wait until a held arrow is let go (docs/05 §5.3, rule 5).
// It talks to the app as measure.js does. The clock is the app's: this file never measures a time.
(() => {
  'use strict';
  const app = window.SalonMeasure;
  if (app === undefined) return;
  const say = (message) => app.postMessage(JSON.stringify(message));

  const MOCK = 'http://127.0.0.1:8899';
  /** Sizes in pixels of a 1920 × 1080 picture; the rest is in bare.css. */
  const SHAPES = {
    // The focused row stays in the third place (docs/05 §5.3, rule 4).
    list: { columns: 1, pitch: 88, lead: 176, rows: 14, ask: 'live', across: 0 },
    // The focused row is under the foot of the one before.
    wall: { columns: 6, pitch: 369, lead: 93, rows: 5, ask: 'vod', across: 230 },
  };
  /** The first rows don't scroll. */
  const STILL = 2;

  const make = (kind, parent, tag = 'div') => {
    const element = document.createElement(tag);
    element.className = kind;
    parent.append(element);
    return element;
  };
  /** A text that changes without a new node. */
  const words = (kind, parent) => {
    const text = document.createTextNode('');
    make(kind, parent).append(text);
    return (value) => {
      if (text.data !== value) text.data = value;
    };
  };

  let name = '';
  let shape = SHAPES.list;
  let items = [];
  let pool = [];
  let track;
  let frame;
  let about;
  let pitch = 0;
  let index = 0;
  let forward = true;
  let held = false;
  let release = 0;
  let due = 0;

  /** Whole pixels of the screen: a row between two of them would be drawn blurred. */
  const snap = (size) =>
    Math.round((size * innerWidth * devicePixelRatio) / 1920) / devicePixelRatio;
  const lineOf = (at) => Math.floor(at / shape.columns);
  const offset = () => {
    const line = lineOf(index);
    return line < STILL ? 0 : line * pitch - snap(shape.lead);
  };

  /** A plate with its picture, or the first letters of a name without one. */
  const plate = (parent) => {
    const box = make('plate', parent);
    const letters = document.createTextNode('');
    const image = document.createElement('img');
    image.decoding = 'async';
    image.alt = '';
    box.append(letters, image);
    let wanted = '';
    let shown = '';
    const load = () => {
      if (wanted === shown || (held && wanted !== '')) return;
      shown = wanted;
      if (wanted === '') image.removeAttribute('src');
      else image.src = wanted;
    };
    return {
      load,
      show: (item) => {
        wanted = item.stream_icon ?? '';
        const initials = wanted === '' ? item.name.slice(0, 2).toUpperCase() : '';
        if (letters.data !== initials) letters.data = initials;
        // The former item's picture never stands in the new one's place.
        if (wanted !== shown && shown !== '') {
          shown = '';
          image.removeAttribute('src');
        }
        load();
      },
    };
  };

  const makeRow = () => {
    const element = make('row', track);
    const cells = Array.from({ length: shape.columns }, (_, column) => {
      if (name === 'list') {
        const number = words('number soft', element);
        const logo = plate(element);
        const title = words('name', element);
        make('star', element).textContent = '☆';
        return {
          logo,
          show: (item) => {
            number(String(item.num));
            logo.show(item);
            title(item.name);
          },
        };
      }
      const tile = make('tile', element);
      tile.style.left = `${String(snap(column * shape.across))}px`;
      const logo = plate(tile);
      const line = make('words', tile);
      const title = words('name', line);
      const year = words('soft', line);
      return {
        logo,
        show: (item) => {
          logo.show(item);
          title(item.name);
          year(String(item.year ?? ''));
        },
      };
    });
    return { element, cells, line: -1 };
  };

  /** Fills the rows from `first`, `count` of them: those that show another line only. */
  const fill = (first, count) => {
    const last = Math.min(first + count, Math.ceil(items.length / shape.columns));
    for (let line = Math.max(0, first); line < last; line += 1) {
      const row = pool[line % pool.length];
      if (row.line === line) continue;
      row.line = line;
      row.element.style.transform = `translateY(${String(line * pitch)}px)`;
      row.cells.forEach((cell, column) => {
        const item = items[line * shape.columns + column];
        cell.show(item ?? { name: '', num: '' });
      });
    }
  };
  const top = () => Math.floor(offset() / pitch);

  /** What the frame after the focus brings: the row to come, the words about the item. */
  const rest = () => {
    due = 0;
    fill(forward ? top() : top() - 1, pool.length);
    about(items[index]);
  };
  const place = () => {
    const at = offset();
    track.style.transform = `translateY(${String(-at)}px)`;
    const x = snap((index % shape.columns) * shape.across);
    frame.style.transform = `translate(${String(x)}px, ${String(lineOf(index) * pitch - at)}px)`;
  };
  const tell = () => say({ what: 'focus', id: `bare-${name}`, index, at: '#/bare' });

  const letGo = () => {
    held = false;
    for (const row of pool) for (const cell of row.cells) cell.logo.load();
    if (about !== undefined && due === 0) about(items[index]);
  };

  const STEPS = {
    ArrowDown: () => shape.columns,
    ArrowUp: () => -shape.columns,
    ArrowLeft: () => (index % shape.columns === 0 ? 0 : -1),
    ArrowRight: () => (index % shape.columns === shape.columns - 1 ? 0 : 1),
  };
  addEventListener('keydown', (event) => {
    const step = STEPS[event.key]?.();
    if (step === undefined || items.length === 0) return;
    event.preventDefault();
    clearTimeout(release);
    held = event.repeat;
    if (held) release = setTimeout(letGo, 200);
    const next = index + step;
    if (step === 0 || next < 0 || next >= items.length) return;
    // The former move's rest is still to be done: the row that shows now must be there.
    if (due !== 0) {
      cancelAnimationFrame(due);
      rest();
    }
    forward = step > 0;
    index = next;
    place();
    tell();
    due = requestAnimationFrame(() => {
      due = requestAnimationFrame(rest);
    });
  });
  addEventListener('keyup', () => {
    if (!held) return;
    clearTimeout(release);
    letGo();
  });

  const read = async (action, category) => {
    const more = category === undefined ? '' : `&category_id=${category}`;
    const answer = await fetch(
      `${MOCK}/player_api.php?username=USER&password=PASS&action=${action}${more}`,
    );
    return answer.json();
  };

  const does = {
    where: () => Promise.resolve({ id: `bare-${name}`, index }),
    watch: () => Promise.resolve(window.SalonCosts.watch()),
    costs: () => Promise.resolve(window.SalonCosts.read()),

    /** `live`: the channels; anything else: the films. The focus is on the first one. */
    open: async ({ tab, category, name: title }) => {
      name = tab === 'live' ? 'list' : 'wall';
      shape = SHAPES[name];
      const categories = await read(`get_${shape.ask}_categories`);
      items = await read(`get_${shape.ask}_streams`, category);
      pitch = snap(shape.pitch);
      index = 0;
      forward = true;
      held = false;

      const screen = document.createElement('main');
      screen.className = name;
      const rail = make('rail', screen);
      for (const { category_name: text } of categories.slice(0, 16)) {
        make(text === title ? 'name open' : 'name soft', rail, 'p').textContent = text;
      }
      const kinds = name === 'list' ? 'chaînes' : 'films';
      make('heading', screen, 'p').textContent = `${title} · ${String(items.length)} ${kinds}`;
      const information = make('information', screen);
      const logo = name === 'list' ? plate(information) : undefined;
      const line = words('name', information);
      about = (item) => {
        // The large logo waits as the small ones do.
        if (!held) logo?.show(item);
        line(name === 'list' ? `${String(item.num)}  ${item.name}` : `${item.name}  ${item.year}`);
      };
      const view = make('view', screen);
      track = make('track', view);
      frame = make('frame', view);
      pool = Array.from({ length: shape.rows }, makeRow);
      document.body.replaceChildren(screen);
      place();
      rest();
      return `bare-${name}`;
    },
  };

  app.onmessage = (event) => {
    const { id, act, ...given } = JSON.parse(event.data);
    does[act](given).then(
      (value) => say({ what: 'done', id, value }),
      (error) => say({ what: 'failed', id, value: String(error?.message) }),
    );
  };
  document.addEventListener('securitypolicyviolation', (event) => {
    say({ what: 'csp', value: event.effectiveDirective });
  });
  say({ what: 'hello', agent: navigator.userAgent, width: innerWidth, ratio: devicePixelRatio });
})();
