// The `salon` ESLint plugin: the four local safety rules (docs/04 §1.7, ADR-0015 §6, FND-05).
// eslint.config.js loads this file directly; Node 26 strips the types.
import { noJsxLiteralText } from './no-jsx-literal-text.ts';
import { noListAllItemsOnDevice } from './no-list-all-items-on-device.ts';
import { noRawStreamUrlLog } from './no-raw-stream-url-log.ts';
import { noSecureContextApi } from './no-secure-context-api.ts';

export const rules = {
  'no-secure-context-api': noSecureContextApi,
  'no-list-all-items-on-device': noListAllItemsOnDevice,
  'no-raw-stream-url-log': noRawStreamUrlLog,
  'no-jsx-literal-text': noJsxLiteralText,
};

export const salonPlugin = {
  meta: { name: 'salon' },
  rules,
};
