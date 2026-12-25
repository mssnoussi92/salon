// The device report's part (US-52b; DIAG-05; US-52 AC5): what this browser answers about the formats
// of core/capabilities, beside what this device's rules believe, and whether it has touch. A lazy
// chunk that Diagnostics asks for when it opens, so the first download has neither the list nor the
// questions. It plays nothing and sends nothing. With it, in the same chunk: what the home server
// says of itself (CMP-06), when there is one.
import { FORMAT_CHECKS, formatLines } from '@salon/core/capabilities';
import type { CompanionClientLite } from '@salon/core/app';
import type { CapabilityProfile, DeviceInfo, HttpTransport } from '@salon/core/ports';
import { askFormats, type FormatScope } from '@salon/platform-web/formats';
import type { DeviceReport } from '@salon/ui';

export interface DeviceReportDeps extends FormatScope {
  readonly device: DeviceInfo;
  readonly profile: CapabilityProfile;
}

export async function readDeviceReport(deps: DeviceReportDeps): Promise<DeviceReport> {
  const answers = await askFormats(FORMAT_CHECKS, deps);
  const touchPoints: unknown = Reflect.get(deps.navigator, 'maxTouchPoints');
  return {
    formats: formatLines(answers, deps.profile, deps.device.engine.major),
    ...(typeof touchPoints === 'number' ? { touch: touchPoints > 0 } : {}),
  };
}

/**
 * `GET /api/v1/health`'s body, or null without a companion or with another answer. The capabilities
 * are asked first, unless they are known: on a page opened here, they still are on their way.
 */
export async function readHealth(
  companion: Pick<CompanionClientLite, 'capabilities' | 'start'>,
  http: HttpTransport,
  baseUrl: string,
): Promise<unknown> {
  await companion.start();
  if (companion.capabilities.get() === null) return null;
  const response = await http.send({
    url: `${baseUrl}/health`,
    timeoutMs: 2_000,
    maxBytes: 16_000,
    priority: 'background',
    retry: 'never',
    endpoint: 'health',
    op: 'probe-companion',
  });
  return response.status === 200 ? (JSON.parse(await response.text()) as unknown) : null;
}
