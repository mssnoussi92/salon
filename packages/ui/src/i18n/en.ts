// The English catalogue (UI-03; 04 §3.1; 07 §7.2 rule 4): the source of the keys and of each
// message's parameters. It only joins the parts; a feature adds its `messages.en.ts` here and its
// `messages.fr.ts` in fr.ts, in the same order. A lazy chunk of its own: only the active language
// loads (04 §3.1), so import it at run time through `createI18n` only (types are free).
import { componentsEn } from '../components/messages.en.ts';
import { accountsEn } from '../features/accounts/messages.en.ts';
import { browseEn } from '../features/browse/messages.en.ts';
import { diagnosticsEn } from '../features/diagnostics/messages.en.ts';
import { errorsEn } from '../features/errors/messages.en.ts';
import { hereEn } from '../features/handoff/here-messages.en.ts';
import { receiveEn } from '../features/handoff/receive-messages.en.ts';
import { handoffSendEn } from '../features/handoff/send-messages.en.ts';
import { homeServerEn } from '../features/home-server/messages.en.ts';
import { homeEn } from '../features/home/messages.en.ts';
import { languagesEn } from '../features/languages/messages.en.ts';
import { liveEn } from '../features/live/messages.en.ts';
import { movieEn } from '../features/movie-detail/messages.en.ts';
import { onboardingEn } from '../features/onboarding/messages.en.ts';
import { playerAppEn } from '../features/player/app-messages.en.ts';
import { playerEn } from '../features/player/messages.en.ts';
import { searchEn } from '../features/search/messages.en.ts';
import { showEn } from '../features/series-detail/messages.en.ts';
import { settingsEn } from '../features/settings/messages.en.ts';
import { streamLinkEn } from '../features/stream-link/messages.en.ts';
import { tracksEn } from '../features/tracks/messages.en.ts';
import { headerEn } from '../shell/header/messages.en.ts';
import { shellEn } from '../shell/messages.en.ts';
import { combine } from './combine.ts';
import { formatEn } from './messages.en.ts';

export const en = combine(
  formatEn,
  shellEn,
  headerEn,
  componentsEn,
  playerEn,
  liveEn,
  settingsEn,
  tracksEn,
  browseEn,
  movieEn,
  homeEn,
  showEn,
  diagnosticsEn,
  languagesEn,
  errorsEn,
  streamLinkEn,
  onboardingEn,
  accountsEn,
  receiveEn,
  handoffSendEn,
  searchEn,
  // The Android app alone: folded away on the web (assets.d.ts).
  ...((import.meta.env.SALON_ANDROID ? [homeServerEn, playerAppEn, hereEn] : []) as [
    typeof homeServerEn,
    typeof playerAppEn,
    typeof hereEn,
  ]),
);

/** Every message: a string, or a function of its parameters that returns one. */
export type Messages = typeof en;
