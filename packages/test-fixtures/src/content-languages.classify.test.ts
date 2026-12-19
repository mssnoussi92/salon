// CORE-18a runs the classifier and the normaliser over QA-01b's content-language cases (PRD US-63
// AC4; ADR-0019 §1, §7). This file lives here, not in packages/core, because the case loader reads
// files with Node, and the core's TypeScript program has neither Node types nor the DOM.
import {
  CONTENT_LANGUAGE_RULES,
  LANGUAGE_RULE_KINDS,
  classifyCategory,
  normaliseText,
  type LangTag,
} from '@salon/core/domain';
import { describe, expect, it } from 'vitest';
import {
  CLASSIFIER_RULE_KINDS,
  contentLanguageCases,
  normaliserCases,
  type ReviewGroup,
} from './content-languages.ts';

const YOURS: readonly LangTag[] = ['fr', 'ar', 'en', 'sub', 'dub-ar'];

/** The review group from the tags alone (UX §4.17); CORE-18b owns the visibility function. */
const groupOf = (tags: readonly LangTag[]): ReviewGroup =>
  tags.some((t) => YOURS.includes(t)) ? 'yours' : tags.length === 0 ? 'not-sure' : 'other';

const classify = (name: string, kind: Parameters<typeof classifyCategory>[1]) =>
  classifyCategory(name, kind, CONTENT_LANGUAGE_RULES);

describe('the classifier on QA-01b content-language cases (US-63 AC4)', () => {
  const cases = contentLanguageCases();

  it('names the rule kinds the cases use', () => {
    expect([...LANGUAGE_RULE_KINDS]).toEqual([...CLASSIFIER_RULE_KINDS]);
  });

  it.each(cases)('$kind "$name" → $tags by $rules', (c) => {
    const result = classify(c.name, c.kind);
    expect(result.tags).toEqual(c.tags);
    expect([...new Set(result.matched.map((m) => m.rule))]).toEqual(c.rules);
    expect(result.notSure).toBe(c.tags.length === 0);
    expect(groupOf(result.tags)).toBe(c.group);
  });

  it('gets every case right: above the 95 % AC4 asks of the captured list', () => {
    const right = cases.filter((c) => {
      const tags = classify(c.name, c.kind).tags;
      return tags.length === c.tags.length && tags.every((tag, i) => tag === c.tags[i]);
    });
    expect(right.length / cases.length).toBe(1);
  });
});

describe('the normaliser on QA-01b normaliser cases (ADR-0019 §7)', () => {
  it.each(normaliserCases())('$mapping: "$input" → $tokens', ({ input, tokens }) => {
    expect(new Set(normaliseText(input))).toEqual(new Set(tokens));
  });
});
