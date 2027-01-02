// The page's own HttpTransport on the web (03 §3.4.7): the browser `fetch`, for the companion's calls.
// Nothing asks before the first screen has painted (CORE-12), so the code that asks is a file of its
// own, loaded at the first request (docs/04 B7). The data worker has its copy in its own file.
import { fail } from '@salon/core/domain';
import type { HttpTransport } from '@salon/core/ports';
import type { FetchTransportDeps } from '@salon/platform-web';

export function createFetchTransport(deps: FetchTransportDeps): HttpTransport {
  const load = async (): Promise<HttpTransport> =>
    (await import('@salon/platform-web/fetch-transport')).createFetchTransport(deps);
  let loading: Promise<HttpTransport> | undefined;
  return {
    kind: 'fetch',
    canSetRestrictedHeaders: false,
    async send(request) {
      loading ??= load().catch(() => {
        // The file is on the server that was to be asked, so that server doesn't answer. The next
        // request asks for the file again.
        loading = undefined;
        throw fail('PROVIDER_UNREACHABLE', request.op);
      });
      return (await loading).send(request);
    },
  };
}
