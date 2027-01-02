// The French catalogue (UI-03; OD-02, I18N-02; 04 §3.1). Each part `satisfies` its English part,
// and the whole `satisfies Messages`: a missing key, an extra key or a wrong parameter fails the
// type check, so CI fails when a French string is missing (US-61 AC2). A lazy chunk of its own.
import { componentsFr } from '../components/messages.fr.ts';
import { accountsFr } from '../features/accounts/messages.fr.ts';
import { browseFr } from '../features/browse/messages.fr.ts';
import { diagnosticsFr } from '../features/diagnostics/messages.fr.ts';
import { errorsFr } from '../features/errors/messages.fr.ts';
import { hereFr } from '../features/handoff/here-messages.fr.ts';
import { receiveFr } from '../features/handoff/receive-messages.fr.ts';
import { handoffSendFr } from '../features/handoff/send-messages.fr.ts';
import { homeServerFr } from '../features/home-server/messages.fr.ts';
import { homeFr } from '../features/home/messages.fr.ts';
import { languagesFr } from '../features/languages/messages.fr.ts';
import { liveFr } from '../features/live/messages.fr.ts';
import { movieFr } from '../features/movie-detail/messages.fr.ts';
import { onboardingFr } from '../features/onboarding/messages.fr.ts';
import { playerAppFr } from '../features/player/app-messages.fr.ts';
import { playerFr } from '../features/player/messages.fr.ts';
import { searchFr } from '../features/search/messages.fr.ts';
import { showFr } from '../features/series-detail/messages.fr.ts';
import { settingsFr } from '../features/settings/messages.fr.ts';
import { streamLinkFr } from '../features/stream-link/messages.fr.ts';
import { tracksFr } from '../features/tracks/messages.fr.ts';
import { headerFr } from '../shell/header/messages.fr.ts';
import { shellFr } from '../shell/messages.fr.ts';
import { combine } from './combine.ts';
import type { Messages } from './en.ts';
import { formatFr } from './messages.fr.ts';

export const fr = combine(
  formatFr,
  shellFr,
  headerFr,
  componentsFr,
  playerFr,
  liveFr,
  settingsFr,
  tracksFr,
  browseFr,
  movieFr,
  homeFr,
  showFr,
  diagnosticsFr,
  languagesFr,
  errorsFr,
  streamLinkFr,
  onboardingFr,
  accountsFr,
  receiveFr,
  handoffSendFr,
  searchFr,
  // As in en.ts.
  ...((import.meta.env.SALON_ANDROID ? [homeServerFr, playerAppFr, hereFr] : []) as [
    typeof homeServerFr,
    typeof playerAppFr,
    typeof hereFr,
  ]),
) satisfies Messages;
