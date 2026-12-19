// Valibot schemas for companion bodies (04 §3 "Schemas"; 03 §3.4.8, §7.5; ADR-0012 §3,
// ADR-0016). Shared by the client and the server (`setValidatorCompiler`, v0.2).
// Stubs from CORE-01 (07 §4.1 row 15): the two bodies the first consumers need. L3 (BE-2) owns
// core/schemas after it and adds the rest with their items: search and index bodies (v0.2,
// CMP-03a, CORE-16), the import file (LIB-08, v0.2) and settings.
// Each schema's output is checked against its port type in companion.test.ts, so the two can't
// drift: a change to either is a contract PR (07 §7.2 rule 1).
import * as v from 'valibot';
import { SOURCE_TYPES } from '../domain/index.ts';

/**
 * `GET /api/v1/capabilities` → ServerCapabilities (CORE-12; in v0.1 a 404 means no companion).
 * Unknown keys, such as a feature added by a newer server, are dropped; another `apiVersion` fails.
 */
export const ServerCapabilitiesSchema = v.object({
  apiVersion: v.literal(1),
  buildId: v.string(),
  serverTime: v.number(),
  features: v.object({
    handoff: v.boolean(),
    searchIndex: v.boolean(),
    relay: v.boolean(),
    sync: v.boolean(),
    catalogueCache: v.boolean(),
    qaSink: v.boolean(),
  }),
  appOrigins: v.object({
    lan: v.exactOptional(v.string()),
    tailnet: v.exactOptional(v.string()),
  }),
});

/** SourceSecrets: never logged, never stored outside the SecretStore (03 §3.1 rule 6). */
export const SourceSecretsSchema = v.object({
  username: v.exactOptional(v.string()),
  password: v.exactOptional(v.string()),
  mac: v.exactOptional(v.string()),
  token: v.exactOptional(v.string()),
});

/**
 * The handoff envelope (ADR-0012 §3): `PUT` by the phone, read once by the TV (CMP-02, CORE-17,
 * v0.2). `config` stays `unknown` here: the SourceFactory of `sourceType` parses it (ONB-02). The
 * server's 8 KB body limit (03 §7.5) is Fastify's, not the schema's.
 */
export const HandoffEnvelopeSchema = v.object({
  v: v.literal(1),
  enc: v.literal('none'),
  account: v.object({
    sourceType: v.picklist(SOURCE_TYPES),
    nickname: v.exactOptional(v.string()),
    config: v.unknown(),
    secrets: SourceSecretsSchema,
  }),
});
