// Which addresses a build may connect to (CMP-03a; 03 §7.2; ADR-0010 §3): the public ones, and never
// home. A person on the LAN gives the server's address, so without this rule the companion would
// open the hypervisor's page, the router's or a TV's for them. outbound.ts asks it about the address
// a connection is about to use, not about the name.
//
// IPv4 only. At home every device may have a public IPv6 address, so "public" would not mean "not
// ours"; every provider measured answers on IPv4.
import { BlockList, isIPv4 } from 'node:net';
import type { CompanionConfig } from '../../config.ts';

/** IANA's special-purpose networks that aren't on the internet, multicast and the reserved rest. */
export const NOT_PUBLIC = [
  '0.0.0.0/8',
  '10.0.0.0/8',
  '100.64.0.0/10', // the tailnet, and carriers
  '127.0.0.0/8',
  '169.254.0.0/16',
  '172.16.0.0/12',
  '192.0.0.0/24',
  '192.0.2.0/24', // documentation, like 198.51.100.0/24 and 203.0.113.0/24
  '192.88.99.0/24', // relays nobody runs any more
  '192.168.0.0/16',
  '198.18.0.0/15',
  '198.51.100.0/24',
  '203.0.113.0/24',
  '224.0.0.0/4',
  '240.0.0.0/4',
] as const;

const notPublic = new BlockList();
for (const cidr of NOT_PUBLIC) {
  const [network = '', prefix] = cidr.split('/');
  notPublic.addSubnet(network, Number(prefix), 'ipv4');
}

export interface AddressRule {
  /** The LAN and the tailnet from the settings, whatever their range. */
  readonly ownNetworks: readonly BlockList[];
  /** The `dev` instance only. */
  readonly allowLoopback: boolean;
}

/** An instance's rule: the mock provider, on this laptop, is reached by `dev` alone. */
export function addressRuleOf({ instance, lan, tailnet }: CompanionConfig): AddressRule {
  return { ownNetworks: [lan, tailnet], allowLoopback: instance === 'dev' };
}

export function mayConnect(address: string, { ownNetworks, allowLoopback }: AddressRule): boolean {
  if (!isIPv4(address)) return false;
  if (allowLoopback && address.startsWith('127.')) return true;
  return !notPublic.check(address) && !ownNetworks.some((network) => network.check(address));
}
