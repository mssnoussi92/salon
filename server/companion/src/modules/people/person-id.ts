// A person's ID (UI-23; ADR-0024 §9.2): the film database's number, enciphered with a key of this
// instance's own. A browser keeps the address of an actor's page in its history, and anybody can look a
// number of TMDB's up; this says nothing anywhere else. It has to be read back after a restart, when
// nothing is remembered, so it is no HMAC as an index's ID is.
import { createCipheriv, createDecipheriv, createHmac } from 'node:crypto';
import { parsePersonId, type PersonId } from '@salon/core/domain';

const BLOCK_BYTES = 16;
/** Before the number: what makes an ID that nobody here gave an ID of nobody. */
const ZEROS = 12;

export interface PersonIds {
  /** The same one for the same person, each time. */
  idOf(number: number): PersonId;
  /** undefined: it isn't one of ours. */
  numberOf(person: PersonId): number | undefined;
}

/** `key`: the one of the index IDs. This makes another of it, so that no ID of one is one of the other. */
export function createPersonIds(key: Buffer): PersonIds {
  const own = createHmac('sha256', key).update('people').digest();
  // One block, and every one is another: what makes `ecb` a bad choice for a text isn't there.
  const cipherOf = (make: typeof createCipheriv | typeof createDecipheriv) => (block: Buffer) => {
    const cipher = make('aes-256-ecb', own, null).setAutoPadding(false);
    return Buffer.concat([cipher.update(block), cipher.final()]);
  };
  const enciphered = cipherOf(createCipheriv);
  const deciphered = cipherOf(createDecipheriv);
  return {
    idOf(number) {
      const block = Buffer.alloc(BLOCK_BYTES);
      block.writeUInt32BE(number, ZEROS);
      const id = parsePersonId(enciphered(block).toString('hex'));
      if (id === null) throw new RangeError('idOf: not 32 hex characters');
      return id;
    },
    numberOf(person) {
      const block = deciphered(Buffer.from(person, 'hex'));
      const isOurs = block.subarray(0, ZEROS).every((byte) => byte === 0);
      return (isOurs && block.readUInt32BE(ZEROS)) || undefined;
    },
  };
}
