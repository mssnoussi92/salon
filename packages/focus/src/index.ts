// @salon/focus: the focus engine (US-11a) and the input source that feeds it (US-11b). Framework-
// free; the Preact hooks live in packages/ui/src/shell/focus. Design: packages/focus/DESIGN.md.
export { isArrow, toLogicalDir } from './direction.ts';
export { FOCUS_ID_ATTRIBUTE, FOCUS_INDEX_ATTRIBUTE, FOCUS_NUDGE_ATTRIBUTE } from './dom.ts';
export { createFocusEngine } from './engine.ts';
export { lineLength, stepIndex, type IndexShape } from './index-nav.ts';
export * from './input/index.ts';
export {
  FOCUS_CLASS,
  FOCUS_NODE_TYPES,
  FOCUS_SOURCES,
  FREE_ZONE_MAX,
  ZONE_LAYOUTS,
  type ActionResult,
  type ArrowAction,
  type ContainerSpec,
  type CreateFocusEngine,
  type DistributiveOmit,
  type ElementLookup,
  type FocusEngine,
  type FocusEngineOptions,
  type FocusId,
  type FocusNodeSpec,
  type FocusNodeType,
  type FocusOptions,
  type FocusRegistration,
  type FocusSnapshot,
  type FocusSource,
  type FocusTarget,
  type GridSpec,
  type IndexedPatch,
  type IndexedSpec,
  type IndexKeys,
  type ItemSpec,
  type ListSpec,
  type LogicalDir,
  type RememberedPosition,
  type SnapshotTarget,
  type TrapSpec,
  type WritingDirection,
  type ZoneLayout,
  type ZoneSpec,
} from './types.ts';
