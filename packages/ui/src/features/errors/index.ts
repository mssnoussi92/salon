// The error words and their panel (US-51a; DIAG-03, SEC-02; 03 §6.1; 05 §4.14): not a route of its
// own. Every screen that shows an AppError shows it through `AppErrorPanel`, with the core's table
// (`describeError`, core/app/errors) and these words. US-04's check card shows its message with it
// too; US-51b adds the playback and list conditions' automatic parts. `AboutAccount` around a panel
// makes it about a saved account other than the one in use (US-67, US-68).
export {
  AboutAccount,
  AppErrorPanel,
  useAccountContext,
  useErrorSays,
  type AppErrorPanelProps,
} from './app-error-panel.tsx';
