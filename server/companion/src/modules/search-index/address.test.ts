// Which addresses a build may connect to (CMP-03a; 03 §7.2; ADR-0010 §3).
import { BlockList } from 'node:net';
import { describe, expect, it } from 'vitest';
import { mayConnect, NOT_PUBLIC, type AddressRule } from './address.ts';

/** The household's own network, whatever its range: here one that anyone would take for public. */
const lan = new BlockList();
lan.addSubnet('8.8.4.0', 24, 'ipv4');
const SERVER: AddressRule = { ownNetworks: [lan], allowLoopback: false };

const toNumber = (address: string) =>
  address.split('.').reduce((sum, part) => sum * 256 + Number(part), 0);
const toAddress = (value: number) =>
  [24, 16, 8, 0].map((shift) => Math.floor(value / 2 ** shift) % 256).join('.');

/** The first and the last address of a network. */
function endsOf(cidr: string): readonly [string, string] {
  const [network = '', prefix] = cidr.split('/');
  const first = toNumber(network);
  return [toAddress(first), toAddress(first + 2 ** (32 - Number(prefix)) - 1)];
}

describe('mayConnect', () => {
  it.each(['8.8.8.8', '1.1.1.1', '100.63.255.255', '172.32.0.1'])('a public one: %s', (address) => {
    expect(mayConnect(address, SERVER)).toBe(true);
  });

  it.each(NOT_PUBLIC)('nothing in %s, from its first address to its last', (cidr) => {
    const [first, last] = endsOf(cidr);
    expect(mayConnect(first, SERVER)).toBe(false);
    expect(mayConnect(last, SERVER)).toBe(false);
  });

  it('never the household networks of the settings', () => {
    expect(mayConnect('8.8.4.9', SERVER)).toBe(false);
    expect(mayConnect('8.8.5.9', SERVER)).toBe(true);
  });

  it('no IPv6 address, public or not, nor an IPv4 one written as IPv6', () => {
    for (const address of ['2606:4700::1111', '::1', 'fd00::1', '::ffff:8.8.8.8']) {
      expect(mayConnect(address, SERVER)).toBe(false);
    }
  });

  it('nothing that is no address: the name has been looked up by then', () => {
    expect(mayConnect('provider.example', SERVER)).toBe(false);
    expect(mayConnect('', SERVER)).toBe(false);
  });

  it('the mock provider on this laptop, for the dev instance alone, and nothing more', () => {
    const dev = { ...SERVER, allowLoopback: true };
    const reached = NOT_PUBLIC.filter((cidr) => mayConnect(endsOf(cidr)[0], dev));
    expect(reached).toEqual(['127.0.0.0/8']);
    expect(mayConnect('8.8.4.9', dev)).toBe(false);
  });
});
