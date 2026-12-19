// The Xtream SourceFactory (ADR-0004 §1, 03 §3.4.2): parse the config, recognise pasted text,
// compute the credential-free sourceKey (CORE-04a), and create the provider for an account
// session (CORE-04b, CORE-04c).
import type { SourceFactory } from '../../ports/index.ts';
import { parseXtreamConfig, xtreamSourceKey, type XtreamConfig } from './config.ts';
import { parseXtreamPaste } from './paste.ts';
import { createXtreamProvider } from './provider.ts';

export const xtreamFactory: SourceFactory<XtreamConfig> = {
  type: 'xtream',
  parseConfig: parseXtreamConfig,
  parsePaste: parseXtreamPaste,
  sourceKey: xtreamSourceKey,
  create: createXtreamProvider,
};
