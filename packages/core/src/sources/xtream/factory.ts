// The Xtream SourceFactory (ADR-0004 §1, 03 §3.4.2): parse the config, recognise pasted text,
// compute the credential-free sourceKey (CORE-04a), and create the provider for an account
// session (CORE-04b, CORE-04c).
import type { SourceFactory } from '../../ports/index.ts';
import { parseXtreamConfig, xtreamSourceKey, type XtreamConfig } from './config.ts';
import { parseXtreamPaste } from './paste.ts';
import { createXtreamProvider } from './provider.ts';

/**
 * The data worker's: without the reading of pasted text, which is the login form's, on the main
 * thread. It weighs 3 KB (gzip) in the worker's file, a part of the first download (04 §1.5 B6).
 */
export const xtreamDataFactory: SourceFactory<XtreamConfig> = {
  type: 'xtream',
  parseConfig: parseXtreamConfig,
  sourceKey: xtreamSourceKey,
  create: createXtreamProvider,
};

export const xtreamFactory: SourceFactory<XtreamConfig> = {
  ...xtreamDataFactory,
  parsePaste: parseXtreamPaste,
};
