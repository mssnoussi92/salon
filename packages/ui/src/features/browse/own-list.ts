// What Movies and Series load with Salon's own categories (US-72, UI-22), one chunk: the model over them,
// the two lists beside each other, and which rail it is, by theme or by the language and the year. The
// second's own is a chunk more (./origins-stage.ts). The list of their languages comes here too: a screen of
// the provider's categories alone has none.
export { useLanguages } from '../live/languages.tsx';
export { createOriginsStage } from './origins-stage.ts';
export { createSalonModel, withOther, withWayBack } from './salon-model.ts';
