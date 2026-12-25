// The stage's stores without a view (UI-13b design; DESIGN.md §2, §3): who is heard among several
// claims, and what stands before, during and after a screen.
import { writable } from '@salon/core/ports';
import { describe, expect, it, vi } from 'vitest';
import { createClaims } from './claims.ts';
import { createStage, PLAIN_STAGE } from './stage-store.ts';
import type { StageSpec } from './types.ts';

describe('claims: the innermost that says something is heard', () => {
  it('says nothing until a claim speaks', () => {
    const claims = createClaims<string>();
    const claim = claims.claim();
    expect(claims.get()).toBeNull();
    claim.say('Channel A');
    expect(claims.get()).toBe('Channel A');
  });

  it('hears the later place, whichever spoke last, and the earlier one again when it stops', () => {
    const claims = createClaims<string>();
    const screen = claims.claim();
    const inside = claims.claim();
    inside.say('evening');
    screen.say('continue');
    expect(claims.get()).toBe('evening');
    inside.say(null);
    expect(claims.get()).toBe('continue');
    inside.say('evening');
    inside.leave();
    expect(claims.get()).toBe('continue');
  });

  it("the old screen's leaving never silences the new one, in either order", () => {
    const claims = createClaims<string>();
    const old = claims.claim();
    old.say('grid');
    const next = claims.claim();
    next.say('film');
    old.leave();
    expect(claims.get()).toBe('film');
  });

  it('a claim that left is not heard any more', () => {
    const claims = createClaims<string>();
    const claim = claims.claim();
    claim.leave();
    claim.say('late');
    expect(claims.get()).toBeNull();
  });

  it('tells its listeners only when what is heard changed', () => {
    const claims = createClaims<string>();
    const screen = claims.claim();
    const inside = claims.claim();
    inside.say('evening');
    const heard = vi.fn();
    claims.subscribe(heard);
    screen.say('continue');
    expect(heard).not.toHaveBeenCalled();
    inside.leave();
    expect(heard.mock.calls).toEqual([['continue']]);
  });
});

function setup(section: string | null = 'home', spec: StageSpec | null = null) {
  const route = writable<StageSpec | null>(spec);
  const sections = writable(section);
  return { route, section: sections, stage: createStage({ route, section: sections }) };
}

describe('what stands now', () => {
  it('a route that names no stage stands on the plain one, under its section’s lamp', () => {
    expect(setup('live').stage.now.get()).toEqual({ tableTop: 134, light: 'live', lamp: 'full' });
    expect(PLAIN_STAGE).toEqual({ tableTop: 134 });
  });

  it.each([
    ['home', 'home'],
    ['live', 'live'],
    ['movies', 'films'],
    ['series', 'series'],
    ['settings', 'home'],
    [null, 'home'],
  ])('the section %s has the light %s', (section, light) => {
    expect(setup(section).stage.now.get().light).toBe(light);
  });

  it("the route's stage stands from the navigation, before any screen has spoken", () => {
    const { route, section, stage } = setup('movies', { tableTop: 270 });
    const seen = vi.fn();
    stage.now.subscribe(seen);
    section.set(null);
    route.set({ tableTop: 768, light: 'films' });
    expect(stage.now.get()).toEqual({ tableTop: 768, light: 'films', lamp: 'full' });
    expect(seen).toHaveBeenLastCalledWith(stage.now.get());
  });

  it("a screen's own stage wins, keeps the route's light, and gives way when it stops", () => {
    const { stage } = setup(null, { tableTop: 768, light: 'films' });
    const claim = stage.parts.stage.claim();
    claim.say({ tableTop: 376 });
    expect(stage.now.get()).toEqual({ tableTop: 376, light: 'films', lamp: 'full' });
    claim.say(null);
    expect(stage.now.get().tableTop).toBe(768);
  });

  it('a failure lights the player again, lower at each step, and the next screen is full', () => {
    const { route, section, stage } = setup(null, { tableTop: 744, light: 'off' });
    const claim = stage.parts.stage.claim();
    claim.say({ tableTop: 658, light: 'films', lamp: 'low' });
    expect(stage.now.get()).toEqual({ tableTop: 658, light: 'films', lamp: 'low' });
    claim.say({ tableTop: 658, light: 'films', lamp: 'faint' });
    expect(stage.now.get().lamp).toBe('faint');
    route.set({ tableTop: 678 });
    section.set('home');
    claim.leave();
    expect(stage.now.get()).toEqual({ tableTop: 678, light: 'home', lamp: 'full' });
  });

  it("the lamp is never inherited: a screen that says no level burns at full, whatever its route's", () => {
    const { stage } = setup(null, { tableTop: 658, light: 'films', lamp: 'low' });
    expect(stage.now.get().lamp).toBe('low');
    stage.parts.stage.claim().say({ tableTop: 658 });
    expect(stage.now.get()).toEqual({ tableTop: 658, light: 'films', lamp: 'full' });
  });

  it('the same stage said again moves nothing', () => {
    const { stage } = setup();
    const claim = stage.parts.stage.claim();
    claim.say({ tableTop: 376 });
    const seen = vi.fn();
    stage.now.subscribe(seen);
    claim.say({ tableTop: 376, light: 'home', lamp: 'full' });
    expect(seen).not.toHaveBeenCalled();
  });
});
