// The clean name of a channel (CHORE-NAMES-20). `isHeading` is in heading.ts, which the first download
// takes without this file.
import { headingOf } from './heading.ts';
import { withoutMarks } from './marks.ts';

/**
 * The clean name of a channel: without the marks around it, and what a heading says. Its codes and
 * its quality stay, because they tell two copies of one channel apart.
 *
 *   channelTitleOf('↺ Larkhollow News HD') // 'Larkhollow News HD'
 *   channelTitleOf('★☆★ LARKHOLLOW ★☆★')   // 'LARKHOLLOW'
 *   channelTitleOf('############')         // the same: there is nothing else to show
 */
export const channelTitleOf = (name: string): string => headingOf(name) || withoutMarks(name);
