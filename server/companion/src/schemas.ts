// Bodies are checked with the core's Valibot schemas, the same ones the devices use (ADR-0016 §1;
// 03 §7.5): `{ schema: { body: HandoffEnvelopeSchema } }` on a route. A refusal names the fields
// that failed and never holds a value: a handoff's body is credentials.
import { parseWith } from '@salon/core/schemas';
import type { FastifySchemaCompiler } from 'fastify';
import { ApiError } from './errors.ts';

type Schema = Parameters<typeof parseWith>[0];

export const compileSchema: FastifySchemaCompiler<Schema> =
  ({ schema }) =>
  (input: unknown) => {
    const parsed = parseWith(schema, input);
    return parsed.ok
      ? { value: parsed.value }
      : { error: new ApiError(400, 'invalid-body', parsed.error) };
  };
