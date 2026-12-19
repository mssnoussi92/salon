// "Subtitles may not show on this device." (US-44a; PRD US-44 AC9; 05 §4.18): on the detail page of
// an item with the Sub chip, under the action row, when this device's engine can't show the
// subtitle tracks of the item's container (`TrackService.subtitlesMayNotShow`, capability data).
// The kit's Notice: one line with the info icon, never focusable; Play still works.
import { Notice } from '../../components/feedback.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';

export function SubtitleNotice() {
  const { t } = useTranslator();
  return <Notice text={t('tracks.notice')} />;
}
