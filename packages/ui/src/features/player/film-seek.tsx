// The seek bar of a film and an episode (US-42; 05 §4.11.1): each table sets it in its own words and hours.
import { SeekBar } from '../../components/seek-bar.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useStore } from '../../shell/use-store.ts';
import { EDGE_PX } from './edge.ts';
import { handleKey, type KeyHost } from './keys.ts';
import { clockOf } from './time.ts';

export function FilmSeek({ host, buffering }: { readonly host: KeyHost; buffering: boolean }) {
  const { model } = host;
  const { t, format } = useTranslator();
  const { position, duration, buffered } = useStore(model.time);
  const held = useStore(model.scrubbing);
  return (
    <SeekBar
      id="seek"
      label={t('player.seek')}
      position={position}
      duration={duration}
      buffered={buffered}
      valueText={t(
        'player.seek.value',
        format.duration(position * 1000),
        format.duration(duration * 1000),
      )}
      {...(model.uiMode === 'tv' || held ? { timeLabel: clockOf(position) } : {})}
      held={held && model.uiMode !== 'tv'}
      buffering={buffering}
      onScrub={(sec, phase) => model.scrub(sec, phase)}
      edge={EDGE_PX}
      focus={{ onAction: (event) => handleKey(host, event, 'seek') }}
    />
  );
}
