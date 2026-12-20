// What a screen shows instead of content (UI-02b; 05 §4.14, §4.15, §8.2): EmptyState, Notice,
// ErrorPanel, Banner, and the loading shapes.
import { afterEach, describe, expect, it, vi } from 'vitest';
import buttonStyles from './button.module.css';
import { Button } from './button.tsx';
import styles from './feedback.module.css';
import { Banner, EmptyState, ErrorPanel, Notice } from './feedback.tsx';
import spinnerStyles from './spinner.module.css';
import { LoadingLine, Skeleton, Spinner } from './spinner.tsx';
import { byClass, cls, kit, spokenText, type Kit, unmountKits } from './test-support.tsx';

let k: Kit;
afterEach(unmountKits);

describe('EmptyState and Notice', () => {
  it('an empty area says why and what to do, with at most one action', () => {
    k = kit();
    const onPress = vi.fn();
    k.show(
      <EmptyState
        text="Nothing in this category."
        secondary="Pick another one."
        action={{ id: 'langs', label: 'Content languages', onPress }}
      />,
    );
    expect(byClass(k.host, styles, 'emptyText')?.textContent).toBe('Nothing in this category.');
    expect(byClass(k.host, styles, 'emptySecondary')?.textContent).toBe('Pick another one.');
    expect(k.item('langs').classList.contains(cls(buttonStyles, 'secondary'))).toBe(true);
    k.focus('langs');
    k.press('ok');
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('one line alone, with no action', () => {
    k = kit();
    k.show(<EmptyState text="No favourites yet." />);
    expect(k.host.querySelectorAll('p')).toHaveLength(1);
    expect(k.host.querySelector('button')).toBeNull();
  });

  it('a notice: the info shape and one line, never focusable; a live one is a status', () => {
    k = kit();
    k.show(
      <>
        <Notice text="Subtitles may not show on this device." />
        <Notice text="12 shown, 3 hidden." live />
      </>,
    );
    const [plain, live] = Array.from(k.host.querySelectorAll('p'));
    expect(plain?.hasAttribute('role')).toBe(false);
    expect(plain?.querySelector('svg')).not.toBeNull();
    expect(live?.getAttribute('role')).toBe('status');
    expect(k.host.querySelector('button, [tabindex]')).toBeNull();
  });
});

describe('ErrorPanel', () => {
  const view = (onRetry = vi.fn(), details: string | null = 'HTTP 521 · account check') => (
    <ErrorPanel
      id="err"
      title="The server didn't answer"
      sentence="Try again in a minute."
      actions={[
        { id: 'retry', label: 'Try again', onPress: onRetry },
        { id: 'back', label: 'Back', onPress: () => undefined },
      ]}
      {...(details === null ? {} : { details })}
    />
  );

  it('icon, title, sentence, actions; the first is primary and focused when the panel is', () => {
    k = kit();
    const onRetry = vi.fn();
    k.show(view(onRetry));
    const panel = byClass(k.host, styles, 'panel');
    expect(panel?.getAttribute('role')).toBe('alert');
    expect(panel?.querySelector('h2')?.textContent).toBe("The server didn't answer");
    expect(k.item('retry').classList.contains(cls(buttonStyles, 'primary'))).toBe(true);
    expect(k.item('back').classList.contains(cls(buttonStyles, 'secondary'))).toBe(true);
    k.focus('err');
    expect(k.focused()).toBe('retry');
    k.press('ok');
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('Details opens and closes the technical line', () => {
    k = kit();
    k.show(view());
    const details = k.item('err.details');
    expect(details.textContent).toBe('Details');
    expect(details.getAttribute('aria-expanded')).toBe('false');
    expect(byClass(k.host, styles, 'details')).toBeNull();
    k.focus('err.details');
    k.press('ok');
    expect(details.getAttribute('aria-expanded')).toBe('true');
    expect(byClass(k.host, styles, 'details')?.textContent).toBe('HTTP 521 · account check');
    k.press('ok', 'up');
    k.press('ok');
    expect(byClass(k.host, styles, 'details')).toBeNull();
  });

  it('without details, no Details button; not an alert when asked', () => {
    k = kit('fr');
    k.show(
      <ErrorPanel
        id="err"
        title="Titre"
        sentence="Phrase."
        actions={[]}
        details="HTTP 500"
        alert={false}
      />,
    );
    expect(k.item('err.details').textContent).toBe('Détails');
    expect(byClass(k.host, styles, 'panel')?.hasAttribute('role')).toBe(false);
    k.show(view(vi.fn(), null));
    expect(k.host.querySelector('[data-focus-id="k/err.details"]')).toBeNull();
  });

  it('compact (US-51c: over another view) only where asked; the same parts and focus', () => {
    k = kit();
    k.show(view());
    expect(byClass(k.host, styles, 'compact')).toBeNull();
    k.show(<ErrorPanel id="err" title="T" sentence="S." actions={[]} compact />);
    const panel = byClass(k.host, styles, 'panel');
    expect(panel?.classList.contains(cls(styles, 'compact'))).toBe(true);
    expect(panel?.querySelector('h2')?.textContent).toBe('T');
  });
});

describe('Banner', () => {
  it.each([
    ['info', 'info'],
    ['warning', 'warning'],
    ['danger', 'alert'],
  ] as const)('%s: its shape and words, its actions, then ✕', (kind, icon) => {
    k = kit();
    const onDismiss = vi.fn();
    const onRenew = vi.fn();
    k.show(
      <Banner
        id="exp"
        kind={kind}
        text="Your account expires in 5 h 12 min."
        actions={[{ id: 'renew', label: 'Details', onPress: onRenew }]}
        onDismiss={onDismiss}
      />,
    );
    const banner = k.item('exp');
    expect(banner.tagName).toBe('SECTION');
    expect(banner.classList.contains(cls(styles, kind))).toBe(true);
    expect(banner.querySelector('use')?.getAttribute('href')).toContain(`#${icon}`);
    expect(spokenText(banner)).toBe('Your account expires in 5 h 12 min. Details Close');
    k.focus('exp');
    expect(k.focused()).toBe('renew');
    k.press('ok');
    expect(onRenew).toHaveBeenCalledTimes(1);
    k.press('right');
    expect(k.focused()).toBe('exp.close');
    k.press('ok');
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('reachable with Up from the content below, never taking the focus itself', () => {
    k = kit();
    k.show(
      <>
        <Banner id="exp" kind="warning" text="Expires soon." onDismiss={() => undefined} />
        <Button id="below" label="Continue watching" />
      </>,
    );
    k.focus('below');
    expect(k.focused()).toBe('below');
    k.press('up');
    expect(k.focused()).toBe('exp.close');
  });

  it('without onDismiss it has no ✕', () => {
    k = kit();
    k.show(<Banner id="upd" kind="info" text="An update is ready." />);
    expect(k.host.querySelector('button')).toBeNull();
  });

  it('marks its buttons and its ✕ for the phone layout (actions under the words, ✕ at the end)', () => {
    k = kit();
    k.show(
      <Banner
        id="exp"
        kind="warning"
        text="Expires in 5 h 12 min."
        actions={[
          { id: 'replace', label: 'Replace', onPress: () => undefined },
          { id: 'switch', label: 'Switch', onPress: () => undefined },
        ]}
        onDismiss={() => undefined}
      />,
    );
    const buttons = Array.from(k.item('exp').querySelectorAll('button'));
    expect(buttons.map((b) => b.classList.contains(cls(styles, 'bannerButton')))).toEqual([
      true,
      true,
      false,
    ]);
    expect(buttons[2]?.classList.contains(cls(styles, 'bannerClose'))).toBe(true);
  });
});

describe('Spinner, Skeleton and LoadingLine (05 §2.8 Loading, §4.15.1)', () => {
  it('a spinner is decorative and delayed by default', () => {
    k = kit();
    k.show(
      <>
        <Spinner />
        <Spinner size="inline" delayed={false} />
      </>,
    );
    const [delayed, inline] = Array.from(
      k.host.querySelectorAll(`.${cls(spinnerStyles, 'spinner')}`),
    );
    expect(delayed?.getAttribute('aria-hidden')).toBe('true');
    expect(delayed?.classList.contains(cls(spinnerStyles, 'control'))).toBe(true);
    expect(delayed?.classList.contains(cls(spinnerStyles, 'delayed'))).toBe(true);
    expect(inline?.classList.contains(cls(spinnerStyles, 'inline'))).toBe(true);
    expect(inline?.classList.contains(cls(spinnerStyles, 'delayed'))).toBe(false);
  });

  it('skeletons: blocks and text bars, hidden from screen readers', () => {
    k = kit();
    k.show(
      <>
        <Skeleton />
        <Skeleton shape="text" short />
      </>,
    );
    const [block, text] = Array.from(k.host.querySelectorAll(`.${cls(spinnerStyles, 'skeleton')}`));
    expect(block?.classList.contains(cls(spinnerStyles, 'block'))).toBe(true);
    expect(text?.classList.contains(cls(spinnerStyles, 'short'))).toBe(true);
    expect(text?.getAttribute('aria-hidden')).toBe('true');
  });

  it('the loading line is a status with its words', () => {
    k = kit();
    k.show(<LoadingLine text="Loading Action…" />);
    const line = byClass(k.host, spinnerStyles, 'loadingLine');
    expect(line?.getAttribute('role')).toBe('status');
    expect(spokenText(line as HTMLElement)).toBe('Loading Action…');
  });
});
