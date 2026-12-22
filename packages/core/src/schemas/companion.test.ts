import type * as v from 'valibot';
import { describe, expect, expectTypeOf, it } from 'vitest';
import type { SourceSecrets } from '../domain/index.ts';
import type { HandoffAccount, HandoffEnvelope, ServerCapabilities } from '../ports/index.ts';
import {
  HANDOFF_MAX_ACCOUNTS,
  HandoffEnvelopeSchema,
  ServerCapabilitiesSchema,
  SourceSecretsSchema,
  parseWith,
} from './index.ts';

type Out<S extends v.GenericSchema> = v.InferOutput<S>;

const capabilities = {
  apiVersion: 1,
  buildId: '20261208-0000-abcdef0',
  serverTime: 1_796_000_000_000,
  features: {
    handoff: true,
    searchIndex: true,
    relay: false,
    sync: false,
    catalogueCache: false,
    qaSink: false,
  },
  appOrigins: { lan: 'http://192.0.2.10', tailnet: 'http://salon' },
};

const account = {
  sourceType: 'xtream',
  nickname: 'Living room',
  config: { baseUrl: 'http://provider.example:8080' },
  secrets: { username: 'USER', password: 'PASS' },
};
const envelopeOf = (...accounts: readonly unknown[]) => ({ v: 2, enc: 'none', accounts });
const envelope = envelopeOf(account, { ...account, nickname: 'Bedroom' });

describe('schemas match their port types', () => {
  it('in both directions (only readonly differs)', () => {
    expectTypeOf<Out<typeof ServerCapabilitiesSchema>>().toExtend<ServerCapabilities>();
    expectTypeOf<ServerCapabilities>().toExtend<Out<typeof ServerCapabilitiesSchema>>();
    expectTypeOf<Out<typeof HandoffEnvelopeSchema>>().toExtend<HandoffEnvelope>();
    // The port's list is read-only, which a schema's isn't: its accounts are compared on their own.
    type Envelope = Out<typeof HandoffEnvelopeSchema>;
    expectTypeOf<Omit<HandoffEnvelope, 'accounts'>>().toExtend<Omit<Envelope, 'accounts'>>();
    expectTypeOf<HandoffAccount>().toExtend<Envelope['accounts'][number]>();
    expectTypeOf<Out<typeof SourceSecretsSchema>>().toExtend<SourceSecrets>();
    expectTypeOf<SourceSecrets>().toExtend<Out<typeof SourceSecretsSchema>>();
  });
});

describe('ServerCapabilitiesSchema (CORE-12)', () => {
  it('accepts a capabilities body and drops unknown keys', () => {
    const result = parseWith(ServerCapabilitiesSchema, {
      ...capabilities,
      extra: 1,
      features: { ...capabilities.features, laterFeature: true },
    });
    expect(result).toEqual({ ok: true, value: capabilities });
  });

  it('accepts a body without app origins', () => {
    const result = parseWith(ServerCapabilitiesSchema, { ...capabilities, appOrigins: {} });
    expect(result.ok).toBe(true);
  });

  it('refuses another API version or a wrong field, naming the field', () => {
    expect(parseWith(ServerCapabilitiesSchema, { ...capabilities, apiVersion: 2 })).toEqual({
      ok: false,
      error: ['apiVersion'],
    });
    const wrong = { ...capabilities, features: { ...capabilities.features, relay: 'no' } };
    expect(parseWith(ServerCapabilitiesSchema, wrong)).toEqual({
      ok: false,
      error: ['features.relay'],
    });
    expect(parseWith(ServerCapabilitiesSchema, '<html>').ok).toBe(false);
    expect(parseWith(ServerCapabilitiesSchema, null).ok).toBe(false);
  });
});

describe('HandoffEnvelopeSchema (ADR-0012 §3)', () => {
  it('accepts an envelope in the phone’s order, and drops unknown keys', () => {
    const url = 'http://provider.example:8080/live/USER/PASS/1.ts';
    const [first, second] = envelope.accounts as readonly object[];
    const result = parseWith(HandoffEnvelopeSchema, {
      ...envelopeOf({ ...first, url }, second),
      later: 1,
    });
    expect(result).toEqual({ ok: true, value: envelope });
  });

  it('holds 1 to 20 accounts', () => {
    const many = (count: number) => envelopeOf(...Array.from({ length: count }, () => account));
    expect(HANDOFF_MAX_ACCOUNTS).toBe(20);
    expect(parseWith(HandoffEnvelopeSchema, many(1)).ok).toBe(true);
    expect(parseWith(HandoffEnvelopeSchema, many(20)).ok).toBe(true);
    for (const count of [0, 21]) {
      expect(parseWith(HandoffEnvelopeSchema, many(count))).toEqual({
        ok: false,
        error: ['accounts'],
      });
    }
  });

  it('refuses version 1, with its one account, and a later one', () => {
    expect(parseWith(HandoffEnvelopeSchema, { v: 1, enc: 'none', account })).toEqual({
      ok: false,
      error: ['v', 'accounts'],
    });
    for (const v of [1, 3, '2']) {
      expect(parseWith(HandoffEnvelopeSchema, { ...envelope, v })).toEqual({
        ok: false,
        error: ['v'],
      });
    }
  });

  it('refuses an encryption it does not know, or a source type', () => {
    expect(parseWith(HandoffEnvelopeSchema, { ...envelope, enc: 'x25519' })).toEqual({
      ok: false,
      error: ['enc'],
    });
    const other = envelopeOf(account, { ...account, sourceType: 'ftp' });
    expect(parseWith(HandoffEnvelopeSchema, other)).toEqual({
      ok: false,
      error: ['accounts.1.sourceType'],
    });
  });

  it('reports only paths on failure, never the secrets it was given', () => {
    const bad = envelopeOf({ ...account, secrets: { username: 'USER', password: 42 } });
    const result = parseWith(HandoffEnvelopeSchema, bad);
    expect(result).toEqual({ ok: false, error: ['accounts.0.secrets.password'] });
    expect(JSON.stringify(result)).not.toContain('USER');
  });

  it('needs the config key, whatever its value', () => {
    const withoutConfig: Record<string, unknown> = { ...account };
    delete withoutConfig['config'];
    expect(parseWith(HandoffEnvelopeSchema, envelopeOf(withoutConfig))).toEqual({
      ok: false,
      error: ['accounts.0.config'],
    });
    expect(parseWith(HandoffEnvelopeSchema, envelopeOf({ ...account, config: null })).ok).toBe(
      true,
    );
  });
});
