// The page's side of the fake Android app, for the tests of the picture under the page (AND-05a): what the
// Android composition root does with the underlay, over the app's own messages. Imported by tests only; each
// makes its fake app (`@salon/test-fixtures/salon-native`), which refuses what breaks the contract.
import {
  NATIVE_PROTOCOL,
  type AppMessage,
  type PageMessage,
  type SalonNativePort,
} from '@salon/core/ports';
import { createUnderlay, type PictureLayout, type Underlay } from './index.ts';

export interface PageOverApp extends Underlay {
  /** Each `player.layout` the app took, in order. */
  readonly layouts: () => PictureLayout[];
  /** The last one. */
  readonly layout: () => PictureLayout;
}

/** A page that has said `hello`, its underlay on the bridge as the Android composition root puts it. */
export function pageOver(app: {
  connect(): SalonNativePort;
  readonly heard: readonly PageMessage[];
}): PageOverApp {
  const native = app.connect();
  let id = 0;
  const tell = (message: object): void => {
    id += 1;
    native.postMessage(JSON.stringify({ ...message, id }));
  };
  tell({ type: 'hello', protocol: NATIVE_PROTOCOL, buildId: 'test' });
  const underlay = createUnderlay((layout) => tell({ type: 'player.layout', ...layout }));
  native.onmessage = ({ data }) => {
    const message = JSON.parse(data) as AppMessage;
    if (message.type === 'insets') underlay.cover(message);
    if (message.type === 'player.time') underlay.hold(message.buffered);
  };
  const layouts = (): PictureLayout[] =>
    app.heard.flatMap((message) =>
      message.type === 'player.layout'
        ? [{ rect: message.rect, fit: message.fit, subtitles: message.subtitles }]
        : [],
    );
  return {
    ...underlay,
    layouts,
    layout() {
      const last = layouts().pop();
      if (last === undefined) throw new Error('the app knows no place for the picture');
      return last;
    },
  };
}
