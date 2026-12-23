// An index's name (CMP-03a; ADR-0011 §1; US-37 AC4). Invented accounts only.
import { sourceKeyOf } from '@salon/core/domain';
import { describe, expect, it } from 'vitest';
import { indexIdOf } from './identity.ts';

const KEY = Buffer.alloc(32, 7);
const panel = (host: string, port = 8080) => sourceKeyOf('xtream', { scheme: 'http', host, port });
const PANEL = panel('provider.example');

describe('indexIdOf', () => {
  it('names the same account the same way each time, in 32 hex characters', () => {
    const id = indexIdOf(KEY, PANEL, 'USER');
    expect(id).toMatch(/^[0-9a-f]{32}$/);
    expect(indexIdOf(KEY, PANEL, 'USER')).toBe(id);
  });

  it('gives another account, another panel and another server another name', () => {
    const ids = [
      indexIdOf(KEY, PANEL, 'USER'),
      indexIdOf(KEY, PANEL, 'USER2'),
      indexIdOf(KEY, panel('other.example'), 'USER'),
      indexIdOf(Buffer.alloc(32, 8), PANEL, 'USER'),
    ];
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('keeps the host and the user name apart: where one ends is part of what is signed', () => {
    const joined = indexIdOf(KEY, panel('provider.example', 80), '80USER');
    expect(joined).not.toBe(indexIdOf(KEY, panel('provider.example', 8080), 'USER'));
  });
});
