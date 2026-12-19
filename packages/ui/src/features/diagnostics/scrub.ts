// The Diagnostics screen's last mask (US-52a; US-52 AC3; 05 P8; AGENTS.md rule 12). CORE-14 keeps
// items by kind and provider id and redacts ids and details with the logger's secrets; the logger
// redacts credentials in every entry (CORE-03). Neither hides a provider's host. So every value the
// page shows or writes into its report goes through this too, and loses:
// 1. every URL, whatever its scheme (`http://host:8080/live/…`, `blob:http://…`): `scheme://•••`;
// 2. the hosts the app knows (every account's this page has known, US-10), wherever they stand,
//    as whole names, with their port;
// 3. a bracketed IPv6 address and an IPv4 address, with their port;
// 4. any `name.name:port`: a host with its port, known or not.
// A version string after a `/` (`Chrome/120.0.0.0`) stays: rule 3 skips it. False positives only
// hide text; the report is for reading, not parsing.
import { MASK } from '@salon/core/app';

const URL_PATTERN = /\b([a-z][a-z0-9+.-]*):\/\/[^\s"'<>`]*/gi;
const IPV6_PATTERN = /\[[0-9a-f:.]+\](?::\d{1,5})?/gi;
const IPV4_PATTERN = /(^|[^\w./])\d{1,3}(?:\.\d{1,3}){3}(?::\d{1,5})?(?![\w.])/g;
const HOST_PORT_PATTERN =
  /(^|[^\w.@/-])(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*:\d{1,5}(?![\w.])/gi;
const REGEXP_SPECIAL = /[.*+?^${}()|[\]\\]/g;

/**
 * Every `host` in `text`, whatever its case, with its port: the whole name only, never letters
 * inside a word.
 */
function maskHost(text: string, host: string): string {
  if (host === '') return text;
  const name = host.replace(REGEXP_SPECIAL, '\\$&');
  return text.replace(
    new RegExp(`(^|[^a-z0-9-])${name}(?::\\d{1,5})?(?![a-z0-9-])`, 'gi'),
    `$1${MASK}`,
  );
}

/** Masks `text` with the hosts `hosts()` gives at each call (accounts come and go). */
export function createScrubber(
  hosts: () => readonly string[] = () => [],
): (text: string) => string {
  return (text) => {
    let clean = text.replace(URL_PATTERN, (_url, scheme: string) => `${scheme}://${MASK}`);
    for (const host of hosts()) clean = maskHost(clean, host);
    return clean
      .replace(IPV6_PATTERN, MASK)
      .replace(IPV4_PATTERN, (_ip, before: string) => `${before}${MASK}`)
      .replace(HOST_PORT_PATTERN, (_host, before: string) => `${before}${MASK}`);
  };
}
