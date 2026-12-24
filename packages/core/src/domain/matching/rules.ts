// The matching rules, v2 (ADR-0020 §2.2; OD-14 item 4). DATA: the PO tunes it in a data PR with
// fixture tests, bumping `dataVersion` (like the content-language rules, ADR-0019 §1). Quality and
// version words only, already folded; never a real provider's channel or category names (ADR-0001).
//
// Left out on purpose: `full` ("Full HD" leaves `full`, but titles use the word too), `vip` and
// `raw` (packaging words some names keep as part of the channel), and language words such as
// `french` (titles use them: they are never dropped from a title).
import { CONTENT_LANGUAGE_RULES } from '../language/rules.ts';
import type { MatchingRules, MatchRules } from './types.ts';

export const MATCH_RULES: MatchRules = {
  dataVersion: 2,
  qualityWords: [
    'sd',
    'hd',
    'fhd',
    'uhd',
    'ultrahd',
    'qhd',
    '4k',
    '8k',
    'hdr',
    'hevc',
    'h264',
    'h265',
    'x264',
    'x265',
    '720p',
    '1080p',
    '1080i',
    '2160p',
    '50fps',
    '60fps',
    'backup',
  ],
  versionWords: ['multi', 'vf', 'vff', 'vfq', 'vo', 'truefrench'],
  yearMin: 1900,
  yearMax: 2099,
};

/** What the matching functions read by default: the shipped content-language and matching rules. */
export const MATCHING_RULES: MatchingRules = {
  language: CONTENT_LANGUAGE_RULES,
  match: MATCH_RULES,
};
