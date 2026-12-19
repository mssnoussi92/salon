// Parsing an untrusted body with a schema (04 §3 "Schemas", §7.3: `unknown` at every boundary,
// parsed with Valibot). Created by CORE-01 as a stub; L3 (BE-2) owns core/schemas after it.
import * as v from 'valibot';
import type { Result } from '../domain/index.ts';

/**
 * Parses `input` with `schema`. On failure it returns the dotted paths of the fields that failed
 * (`account.secrets.password`), never Valibot's issues: an issue carries the input value, and a
 * handoff envelope's input holds credentials (AGENTS.md rule 12). Unknown keys are dropped by
 * `v.object`, so the value holds only what the schema names.
 */
export function parseWith<TSchema extends v.GenericSchema>(
  schema: TSchema,
  input: unknown,
): Result<v.InferOutput<TSchema>, readonly string[]> {
  const result = v.safeParse(schema, input);
  if (result.success) return { ok: true, value: result.output };
  return { ok: false, error: result.issues.map((issue) => v.getDotPath(issue) ?? '') };
}
