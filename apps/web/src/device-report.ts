// The device report's part (US-52b; DIAG-05; US-52 AC5): what this browser answers about the formats
// of core/capabilities, beside what this device's rules believe, and whether it has touch. A lazy
// chunk that Diagnostics asks for when it opens, so the first download has neither the list nor the
// questions. It plays nothing and sends nothing.
import { FORMAT_CHECKS, formatLines } from '@salon/core/capabilities';
import type { CapabilityProfile, DeviceInfo } from '@salon/core/ports';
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
