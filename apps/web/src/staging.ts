/**
 * The staging channel is the `:8080` origin, on the LAN address and on the tailnet name alike
 * (ADR-0009 §3; docs/06 §3.9). It is decided at run time, never at build time, so the build that
 * staging shows is byte for byte the one production gets when it is promoted (07 FND-07).
 */
export function isStagingOrigin(location: Pick<Location, 'port'>): boolean {
  return location.port === '8080';
}
