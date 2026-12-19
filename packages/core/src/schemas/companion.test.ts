import type * as v from 'valibot';
import { describe, expect, expectTypeOf, it } from 'vitest';
import type { SourceSecrets } from '../domain/index.ts';
import type { HandoffEnvelope, ServerCapabilities } from '../ports/index.ts';
import {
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

const envelope = {
  v: 1,
  enc: 'none',
  account: {
    sourceType: 'xtream',
    nickname: 'Living room',
    config: { baseUrl: 'http://provider.example:8080' },
    secrets: { username: 'USER', password: 'PASS' },
  },
};

describe('schemas match their port types', () => {
  it('in both directions (only readonly differs)', () => {
    expectTypeOf<Out<typeof ServerCapabilitiesSchema>>().toExtend<ServerCapabilities>();
    expectTypeOf<ServerCapabilities>().toExtend<Out<typeof ServerCapabilitiesSchema>>();
    expectTypeOf<Out<typeof HandoffEnvelopeSchema>>().toExtend<HandoffEnvelope>();
    expectTypeOf<HandoffEnvelope>().toExtend<Out<typeof HandoffEnvelopeSchema>>();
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
  it('accepts an envelope and drops unknown keys', () => {
    const result = parseWith(HandoffEnvelopeSchema, {
      ...envelope,
      account: { ...envelope.account, url: 'http://provider.example:8080/live/USER/PASS/1.ts' },
    });
    expect(result).toEqual({ ok: true, value: envelope });
  });

  it('refuses another version, an encryption it does not know, or a source type', () => {
    expect(parseWith(HandoffEnvelopeSchema, { ...envelope, v: 2 }).ok).toBe(false);
    expect(parseWith(HandoffEnvelopeSchema, { ...envelope, enc: 'x25519' }).ok).toBe(false);
    const other = { ...envelope, account: { ...envelope.account, sourceType: 'ftp' } };
    expect(parseWith(HandoffEnvelopeSchema, other)).toEqual({
      ok: false,
      error: ['account.sourceType'],
    });
  });

  it('reports only paths on failure, never the secrets it was given', () => {
    const bad = {
      ...envelope,
      account: { ...envelope.account, secrets: { username: 'USER', password: 42 } },
    };
    const result = parseWith(HandoffEnvelopeSchema, bad);
    expect(result).toEqual({ ok: false, error: ['account.secrets.password'] });
    expect(JSON.stringify(result)).not.toContain('USER');
  });

  it('needs the config key, whatever its value', () => {
    const withoutConfig: Record<string, unknown> = { ...envelope.account };
    delete withoutConfig['config'];
    expect(parseWith(HandoffEnvelopeSchema, { ...envelope, account: withoutConfig })).toEqual({
      ok: false,
      error: ['account.config'],
    });
  });
});
