// The component kit v1 (UI-02b; 05 §8.1, §8.2): every component with its states, built on the
// tokens and focus-ring classes (UI-02a), the focus binding (US-11a) and i18n (UI-03). Features
// compose these; a screen never restyles one (05 §8.3).
export { Artwork } from './artwork.tsx';
export type { ArtworkProps, ArtworkShape } from './artwork.tsx';
export {
  CARD_CHIPS,
  LanguageChips,
  PlayabilityBadge,
  StatusBadge,
  TagChip,
  WatchedBadge,
} from './badges.tsx';
export type {
  LanguageChipsProps,
  PlayabilityBadgeProps,
  StatusBadgeProps,
  StatusKind,
  TextBadgeProps,
} from './badges.tsx';
export { Button, ToggleButton } from './button.tsx';
export type { ButtonProps, ButtonVariant, ToggleButtonProps } from './button.tsx';
export {
  ChannelTile,
  ChannelTileSkeleton,
  ContinueCard,
  PosterCard,
  PosterCardSkeleton,
  SectionTile,
} from './cards.tsx';
export type {
  ChannelTileProps,
  ContinueCardProps,
  PosterCardProps,
  SectionTileProps,
} from './cards.tsx';
export { OptionsMenu, SegmentedTabs, Select, Switch, Tab } from './choice.tsx';
export type {
  MenuOption,
  OptionsMenuProps,
  Segment,
  SegmentedTabsProps,
  SegmentRatio,
  SelectProps,
  SwitchProps,
  TabProps,
} from './choice.tsx';
export type { ControlBinding, FocusableProps } from './control.ts';
export { EndsAt } from './ends-at.tsx';
export type { EndsAtProps } from './ends-at.tsx';
export { Banner, EmptyState, ErrorPanel, Notice } from './feedback.tsx';
export type {
  BannerKind,
  BannerProps,
  EmptyStateProps,
  ErrorPanelProps,
  NoticeProps,
  PanelAction,
} from './feedback.tsx';
export { PasswordField, SHOW_PASSWORD_MS, TextField } from './field.tsx';
export { createImagePipeline, IMAGE_LOADS_AT_ONCE, watchImageScreen } from './image-pipeline.ts';
export type { ImagePipeline, ImagePipelineOptions } from './image-pipeline.ts';
export type { PasswordFieldProps, TextFieldProps } from './field.tsx';
export { Dialog, Sheet } from './overlays.tsx';
export type { DialogProps, SheetProps } from './overlays.tsx';
export { Ornament } from './ornament.tsx';
export type { OrnamentProps } from './ornament.tsx';
export { InitialsTile, Plate } from './plate.tsx';
export type { InitialsTileProps, PlateProps } from './plate.tsx';
export { createPressFeedback, PRESSED_ATTRIBUTE } from './press-feedback.ts';
export {
  AccountRow,
  CategoryRow,
  ChannelRow,
  CheckRow,
  EpisodeRow,
  OrderRow,
  RowSkeleton,
  SettingsRow,
} from './rows.tsx';
export type {
  AccountRowProps,
  CategoryRowProps,
  ChannelRowProps,
  CheckRowProps,
  EpisodeRowProps,
  OrderRowProps,
  RowSkeletonProps,
  SettingsRowProps,
} from './rows.tsx';
export { SeekBar } from './seek-bar.tsx';
export type { SeekBarProps } from './seek-bar.tsx';
export { SideSheet } from './side-sheet.tsx';
export type { SideSheetGroup, SideSheetProps, SideSheetRow } from './side-sheet.tsx';
export { LoadingLine, Skeleton, Spinner } from './spinner.tsx';
export type { LoadingLineProps, SkeletonProps, SpinnerProps } from './spinner.tsx';
export { Thread } from './thread.tsx';
export type { ThreadProps } from './thread.tsx';
