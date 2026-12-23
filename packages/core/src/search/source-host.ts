import type { ItemSummary } from '../domain/index.ts';

/**
 * Stands for the account's own host in an index file and in every answer made from one (CMP-03a,
 * CORE-16): `http://source.invalid:8080/logo/1.png`. The companion takes the host out, the device
 * puts it back.
 */
export const SOURCE_HOST = 'source.invalid';

/** The item with the account's own host where the companion hid it (CORE-16, CMP-05). */
export function withOwnHost(item: ItemSummary, host: string): ItemSummary {
  const back = (text: string): string => text.split(SOURCE_HOST).join(host);
  const { name, title, image, epgChannelId } = item;
  return {
    ...item,
    name: back(name),
    title: back(title),
    ...(image === undefined ? {} : { image: back(image) }),
    ...(epgChannelId === undefined ? {} : { epgChannelId: back(epgChannelId) }),
  };
}
