// The input source (US-11b; DESIGN.md §13): keys to InputEvents through the device's key map, key
// phases and hold time, the input mode and the root attributes, the key log.
export { holdStage } from './hold.ts';
export { INPUT_MODE_ATTRIBUTE, KEY_REPEAT_ATTRIBUTE } from './root-attributes.ts';
export { createInputSource } from './source.ts';
export {
  INITIAL_INPUT_MODE,
  type InputSourceHandle,
  type InputSourceOptions,
  type KeyIdentity,
  type KeyLogEntry,
  type KeyLookup,
} from './types.ts';
