// The app shell's public API (UI-01): the composition root builds it, features plug into it.
export { useApp, useUiMode } from './context.ts';
export { createShell, type Shell, type ShellOptions } from './create-shell.ts';
export * from './focus/index.ts';
export { engineFocusKeeper } from './focus-keeper.ts';
export { useHeaderSlide } from './header/header.tsx';
export { browserAddressBar, buildPath } from './router.ts';
export { defineScreen } from './screen.ts';
export type {
  CategoryChoices,
  ChoiceRow,
  NoticeLine,
  SlotKey,
  StageLamp,
  StageLight,
  StageSpec,
  TableSlot,
  TitleLine,
  WallSays,
  WindowPicture,
} from './stage/types.ts';
export {
  useCategoryChoices,
  useNoticeLine,
  useStage,
  useTableSlot,
  useTitleLine,
  useWall,
} from './stage/use-stage.ts';
export { Window, type WindowProps } from './touch/window.tsx';
export type {
  AccountPages,
  AccountSwitcher,
  AcrossAccounts,
  AddressBar,
  AppContext,
  AppEnv,
  AppServices,
  BackOutcome,
  CloseReason,
  DialogSpec,
  FeatureModule,
  FocusKeeper,
  HeaderAccount,
  HeaderAccountsView,
  HeaderAccountView,
  HeaderControl,
  HeaderOptions,
  NavigateOptions,
  Navigation,
  Overlays,
  PageAccount,
  RouteDef,
  RouteParams,
  ScreenModel,
  ScreenModule,
  ScreenProps,
  SwitcherOpening,
  ToastSpec,
  TogetherLists,
  TopSection,
  TouchLight,
  UiModeChoice,
  UiModeControl,
  UiModeSource,
  UiModeState,
  VideoSlot,
} from './types.ts';
export {
  bindUiModeRoot,
  createUiMode,
  detectUiMode,
  parseUiMode,
  parseUiModeChoice,
  type UiModeHandle,
  type UiModeOptions,
} from './ui-mode.ts';
export { useStore } from './use-store.ts';
// The focus engine and the input source the composition root makes before the shell (US-11a,
// US-11b; WSK-01), re-exported so apps/web needs no dependency of its own on @salon/focus.
export {
  createFocusEngine,
  createInputSource,
  INITIAL_INPUT_MODE,
  type CreateFocusEngine,
  type FocusEngine,
  type InputSourceHandle,
  type KeyLogEntry,
} from '@salon/focus';
