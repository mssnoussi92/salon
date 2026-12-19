import { noListAllItemsOnDevice } from './no-list-all-items-on-device.ts';
import { run, syntaxTester } from './test-support.ts';

const CORE = 'packages/core/src/data/catalogue-repository.ts';
const WEB = 'apps/web/src/main.ts';
const SERVER = 'server/companion/src/modules/index/build.ts';
const device = { messageId: 'device' as const };

run(syntaxTester(), 'salon/no-list-all-items-on-device', noListAllItemsOnDevice, {
  valid: [
    // Declaring and implementing the method is allowed everywhere (ADR-0004 §5).
    {
      filename: 'packages/core/src/ports/source.ts',
      code: 'interface SourceProvider { listAllItems?(kind: string): AsyncIterable<unknown[]>; }',
    },
    {
      filename: 'packages/core/src/sources/xtream/provider.ts',
      code: 'class Xtream { async *listAllItems() { yield []; } }',
    },
    { filename: CORE, code: 'const fake = { listAllItems() { return []; } };' },
    { filename: CORE, code: 'class Fake { constructor() { this.listAllItems = () => []; } }' },
    // Devices load one category at a time.
    { filename: CORE, code: "const pages = provider.listItems('vod', '12');" },
    { filename: CORE, code: "const canList = 'listAllItems' in provider;" },
    // The companion's index builder may call it.
    {
      filename: SERVER,
      code: "for await (const page of provider.listAllItems('vod')) { index.add(page); }",
    },
    { filename: SERVER, code: 'const { listAllItems } = provider;' },
  ],
  invalid: [
    { filename: CORE, code: "const pages = provider.listAllItems('vod');", errors: [device] },
    { filename: WEB, code: "const pages = provider.listAllItems?.('vod');", errors: [device] },
    { filename: WEB, code: "const pages = provider['listAllItems']('vod');", errors: [device] },
    { filename: CORE, code: 'const all = provider.listAllItems;', errors: [device] },
    { filename: CORE, code: 'const { listAllItems } = provider;', errors: [device] },
    {
      filename: CORE,
      code: 'function build({ listAllItems }: SourceProvider) { return listAllItems; }',
      errors: [device],
    },
    // Only the top-level server/ folder counts, not a folder called "server" elsewhere.
    {
      filename: 'packages/core/src/server/fake.ts',
      code: "const pages = provider.listAllItems('vod');",
      errors: [device],
    },
  ],
});
