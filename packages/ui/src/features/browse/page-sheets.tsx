// The two sheets of the rail by language and by year off the TV (UI-22 c; 05 §4.7.1): the languages, and the
// filters. Each has all its choices in sight, and the films change behind it.
// - The languages: the countries set in under Arabic, the open one in view, the provider's categories last.
//   One opens it, and closes the sheet.
// - The filters: chips, of which several genres can be on at once; nothing closes it but its keys.
import type { OriginFilters, OriginPlace, OriginRail, OriginRailVisit } from '@salon/core/app';
import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Button } from '../../components/button.tsx';
import { cx, useControl } from '../../components/control.ts';
import { Sheet } from '../../components/sheet.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import { Icon } from '../../icons/index.ts';
import { useApp } from '../../shell/context.ts';
import { FocusZone, useFocusEngine } from '../../shell/focus/index.ts';
import { useStore } from '../../shell/use-store.ts';
import { FOCUS_RING_CLASSES, INTERACTION_CLASSES } from '../../styles/index.ts';
import frame from '../live/frame.module.css';
import { themeName } from '../live/salon-words.ts';
import type { PageHost } from './origins-model.ts';
import styles from './origins-page.module.css';
import {
  isByLanguage,
  isCountry,
  isFiltered,
  NO_FILTERS,
  originOf,
  RATINGS,
} from './origins-words.ts';
import { isWhole, useReading } from './rules.tsx';

const KEY = [FOCUS_RING_CLASSES.ring, INTERACTION_CLASSES.control];
const LANGUAGES = 'languages';
const FILTERS = 'filters-sheet';
const titleOf = (sheet: string): string => `${sheet}-title`;

/** The rail of now: while it is decided anew, as somebody takes part or doesn't any more, the last one. */
export function useRail(visit: OriginRailVisit): OriginRail | null {
  const state = useStore(visit.state);
  const last = useRef<OriginRail | null>(null);
  if (state.s === 'ready') last.current = state.rail;
  return last.current;
}

interface Opened {
  readonly open: () => void;
  readonly isOpen: boolean;
}

function useSheet(id: string, render: (close: () => void) => ComponentChildren): Opened {
  const { overlays } = useApp();
  const [isOpen, setOpen] = useState(false);
  const latest = useRef(render);
  latest.current = render;
  const open = useMemo(
    () => (): void => {
      setOpen(true);
      overlays.openDialog({
        labelledBy: titleOf(id),
        onClose: () => setOpen(false),
        render: (close) => <>{latest.current(close)}</>,
      });
    },
    [overlays, id],
  );
  return { open, isOpen };
}

// ---- The languages ----

function Place(props: {
  readonly id: string;
  readonly name: string;
  readonly isOpen?: boolean;
  readonly isUnder?: boolean;
  readonly isLast?: boolean;
  readonly onPress: () => void;
}) {
  const { isOpen = false } = props;
  const ref = useControl(props.id, undefined);
  return (
    <div
      class={cx(
        styles.place,
        frame.entry,
        isOpen && frame.entryOpen,
        props.isUnder === true && frame.entryUnder,
        props.isLast === true && frame.entryRuled,
      )}
    >
      <button
        ref={ref}
        type="button"
        class={cx(frame.entryKey, ...KEY)}
        aria-current={isOpen ? 'true' : undefined}
        onClick={props.onPress}
      >
        {props.name}
      </button>
    </div>
  );
}

const placeId = (place: OriginPlace | 'provider'): string => `${LANGUAGES}.${place}`;

function LanguagesSheet(props: PageHost & { readonly close: () => void }) {
  const { names, visit, enter, toProvider, close } = props;
  const { t } = useTranslator();
  const rail = useRail(visit);
  const list = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const open = list.current?.querySelector('[aria-current]');
    const scroller = list.current?.parentElement;
    if (open == null || scroller == null) return;
    const from = open.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
    // A third of the way down, when it is further.
    scroller.scrollTop += Math.max(0, from - scroller.clientHeight / 3);
  }, []);
  const then = (act: () => void) => (): void => {
    close();
    act();
  };
  return (
    <Sheet
      id={LANGUAGES}
      titleId={titleOf(LANGUAGES)}
      title={t('live.salon.languages')}
      onClose={close}
      defaultChild={placeId(rail?.place ?? 'provider')}
    >
      <div ref={list}>
        {rail?.places.map((place) => (
          <Place
            key={place}
            id={placeId(place)}
            name={names.place(place, t)}
            isOpen={rail.place === place}
            isUnder={isCountry(place)}
            onPress={then(() => enter(place))}
          />
        ))}
        <Place
          id={placeId('provider')}
          name={t('live.salon.to.provider')}
          isLast
          onPress={then(toProvider)}
        />
      </div>
    </Sheet>
  );
}

export const useLanguagesSheet = (host: PageHost): Opened =>
  useSheet(LANGUAGES, (close) => <LanguagesSheet {...host} close={close} />);

// ---- The filters ----

interface Choice {
  readonly id: string;
  readonly label: string;
  readonly isOn: boolean;
  readonly onPress: () => void;
}

function ChoiceKey({ id, label, isOn, onPress }: Choice) {
  const ref = useControl(`${FILTERS}.${id}`, undefined);
  return (
    <button
      ref={ref}
      type="button"
      class={cx(styles.choice, ...KEY)}
      aria-pressed={isOn}
      onClick={onPress}
    >
      {isOn && <Icon name="check" size="inline" />}
      {label}
    </button>
  );
}

/** The choices of one question, its name over them. They wrap. */
function Choices(props: {
  readonly id: string;
  readonly heading: string;
  readonly choices: readonly Choice[];
}) {
  const headingId = `${useFocusEngine().scoped(FILTERS)}-${props.id}`;
  return (
    <div role="group" aria-labelledby={headingId} class={styles.question}>
      <h3 id={headingId} class={styles.heading}>
        {props.heading}
      </h3>
      <FocusZone id={`${FILTERS}.${props.id}`} layout="row" class={styles.choices}>
        {props.choices.map((choice) => (
          <ChoiceKey key={choice.id} {...choice} />
        ))}
      </FocusZone>
    </div>
  );
}

/** "See the 38 films", once that is a total of what the filters give; it closes the sheet. */
function SeeKey({ model, names, close }: PageHost & { readonly close: () => void }) {
  const { format } = useTranslator();
  const list = useStore(model.list);
  const { length } = useStore(model.items);
  useReading(model);
  const isRuled = originOf(useStore(model.selected)) !== undefined;
  const isTotal = isRuled && list.s === 'ready' && length > 0 && isWhole(model);
  return (
    <Button
      id={`${FILTERS}.see`}
      label={names.say().see[model.section.kind](isTotal ? format.number(length) : null, length)}
      onPress={close}
    />
  );
}

function FiltersSheet(props: PageHost & { readonly close: () => void }) {
  const { names, visit, genres: all, apply, model, close } = props;
  const { t } = useTranslator();
  const words = names.say();
  const rail = useRail(visit);
  const filters = rail?.filters ?? NO_FILTERS;
  const { genres, ratingMin, availableIn } = filters;
  // What is open, not the language: the Top 500 is of them all, and every filter rules it.
  const place = rail?.open.place ?? 'all';
  // With the one that is on, which may be offered no more: it is there to be taken off.
  const offered = new Set([...(rail?.availableIn ?? []), ...(availableIn ? [availableIn] : [])]);
  const only = <V,>(now: V, value: V, id: string, label: string, next: Partial<OriginFilters>) => ({
    id,
    label,
    isOn: now === value,
    onPress: () => apply({ ...filters, ...next }),
  });
  const { kind } = model.section;
  return (
    <Sheet
      id={FILTERS}
      titleId={titleOf(FILTERS)}
      title={words.filters}
      side
      onClose={close}
      {...(isFiltered(filters, place) && {
        aside: (
          <Button
            id={`${FILTERS}.clear`}
            label={words.clearAll}
            name={words.clear}
            variant="ghost"
            onPress={() => apply(NO_FILTERS)}
          />
        ),
      })}
      foot={<SeeKey {...props} />}
    >
      <Choices
        id="rating"
        heading={words.rating}
        choices={RATINGS.map((least) =>
          only(
            ratingMin,
            least,
            `rating-${String(least)}`,
            least === null ? words.any : words.ratingFrom(least),
            { ratingMin: least },
          ),
        )}
      />
      {!isByLanguage(place) && offered.size > 0 && (
        <Choices
          id="available"
          heading={words.available}
          choices={[null, ...offered].map((tag) =>
            only(
              availableIn,
              tag,
              `available-${String(tag)}`,
              tag === null ? words.any : t(`live.salon.group.${tag}`),
              { availableIn: tag },
            ),
          )}
        />
      )}
      <Choices
        id="genre"
        heading={words.genre}
        choices={all.map((genre) => {
          const isOn = genres.includes(genre);
          // In the order of the sheet, whichever came first: the same filters are the same list.
          const next = all.filter((each) => (each === genre ? !isOn : genres.includes(each)));
          return {
            id: `genre-${genre}`,
            label: themeName(t, kind, genre),
            isOn,
            onPress: () => apply({ ...filters, genres: next }),
          };
        })}
      />
    </Sheet>
  );
}

export const useFiltersSheet = (host: PageHost): Opened =>
  useSheet(FILTERS, (close) => <FiltersSheet {...host} close={close} />);
