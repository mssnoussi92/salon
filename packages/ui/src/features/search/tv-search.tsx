// Search on the TV, with its remote (S14; UI-10; 05 §4.10): the field on the wall, and beside it what the
// remote is on; on the table one row a kind, its name at the start. A chunk of its own, with its
// stylesheet: the phone, the Fold and the laptop have search-screen.tsx, over the same model.
// - The TV's own keyboard (UX-13), which covers the foot of the screen: the field and the first row end
//   above its middle. The three rows fit the table, so nothing ever scrolls down.
// - The keyboard's OK goes to the first result, Back stays on the field; from a result Back is the field,
//   then Home (05 §5.2).
// - Nothing that comes late takes the focus or moves a card on screen (search-model.ts `among`).
import type { SearchCard } from '@salon/core/app';
import type { CatalogueKind } from '@salon/core/domain';
import { writable } from '@salon/core/ports';
import type { FocusTarget } from '@salon/focus';
import { useCallback, useLayoutEffect, useMemo, useRef } from 'preact/hooks';
import { chipNames } from '../../components/badges.tsx';
import { cx } from '../../components/control.ts';
import { isolate } from '../../i18n/bidi.ts';
import { ProviderText } from '../../i18n/provider-text.tsx';
import { useTranslator } from '../../i18n/use-translator.ts';
import { useApp, useImagePipeline } from '../../shell/context.ts';
import { FocusZone, useFocusEngine } from '../../shell/focus/index.ts';
import { useNicknames } from '../../shell/nicknames.ts';
import { useStage } from '../../shell/stage/use-stage.ts';
import type { ScreenProps } from '../../shell/types.ts';
import { useStore } from '../../shell/use-store.ts';
import { UTILITY_CLASSES } from '../../styles/index.ts';
import { VirtualList } from '../../virtual/virtual-list.tsx';
import { nextDrawings } from '../home/ornaments.ts';
import { paintedCards, rail, type CardLook } from '../home/tv-cards.tsx';
import homeStyles from '../home/tv-home.module.css';
import { sourcesSaid } from '../live/across.tsx';
import {
  cardKey,
  chipsOf,
  Found,
  Nothing,
  ONE_ACCOUNT,
  PART_WORDS,
  Status,
  useAmong,
  useFirstCards,
  useTwins,
} from './parts.tsx';
import { FIELD, SearchField } from './search-field.tsx';
import type { SearchModel } from './search-model.ts';
import styles from './tv-search.module.css';
import type { ResultGroup } from './types.ts';

/** The table's edge (05 §3.2). */
const EDGE = { tableTop: 270 } as const;

/** In TV px: the first row, 243 high at most from 292, ends above 540, the middle of the screen. */
const PLATES = rail(288, 162, 30);
const POSTERS = rail(162, 243, 30);

/** The keyboard's OK before its answer: the focus goes to the first result within this time, or not at all. */
export const GO_MS = 2000;

/** Its rows are on the table from the start. */
const AWAKE = writable(true);

/** Painted cards never render it (virtual/types.ts `painted`). */
const NoTile = (): null => null;

const rowOf = (kind: CatalogueKind): string => `row.${kind}`;

/** One kind's cards, painted as Home's are. */
function Row(props: {
  readonly model: SearchModel;
  readonly group: ResultGroup;
  readonly order: number;
  /** Before the list's own Back, which is its first card. */
  readonly onBack: (at: FocusTarget) => boolean;
}) {
  const { model, group, order, onBack } = props;
  const { kind, cards } = group;
  const { t, format } = useTranslator();
  const app = useApp();
  const images = useImagePipeline();
  const nickname = useNicknames();
  const together = useStore(app.accounts?.together ?? ONE_ACCOUNT);
  const { scoped } = useFocusEngine();
  const { key, onScrolled } = useFirstCards(model, kind, cards);
  const isLive = kind === 'live';

  const next = useMemo(
    () =>
      nextDrawings(
        isLive
          ? []
          : cards.map((card) => {
              const { title, image } = card.sources[0].item;
              return { key: card.key, title, pictured: image !== undefined };
            }),
      ),
    [cards, isLive],
  );
  const look = (card: SearchCard): CardLook => {
    const { item, accountId } = card.sources[0];
    const { title, year, image } = item;
    const from = together ? nickname(accountId) : undefined;
    const chips = isLive ? [] : chipsOf(card);
    const said = [
      isolate(title),
      year === undefined ? '' : String(year),
      isLive ? (sourcesSaid(card.sources, nickname, t)?.count ?? '') : chipNames(chips, t),
    ];
    const name =
      said.filter((part) => part !== undefined && part !== '').join(', ') +
      (from === undefined ? '' : t('home.card.from', from));
    if (isLive) return { title, name, plate: { logo: image }, named: true };
    return {
      title,
      name,
      chips,
      picture: image && images.urlFor(image, 'poster'),
      next: next.has(card.key),
    };
  };
  const latest = useRef(look);
  latest.current = look;
  // The names of the accounts and the language are what changes under the same cards.
  const changed = useMemo(() => writable(0), []);
  useLayoutEffect(() => changed.update((n) => n + 1), [changed, nickname, together, t, next]);
  const painted = useMemo(
    () =>
      paintedCards<SearchCard>({
        app,
        images,
        awake: AWAKE,
        changed,
        look: (card) => latest.current(card),
        open: (card) => model.open(kind, card),
      }),
    [app, images, changed, model, kind],
  );
  const titleId = scoped(`title-${kind}`);
  return (
    <section class={styles.row}>
      <h2 id={titleId} class={styles.name}>
        {t(PART_WORDS[kind])}
        <span class={styles.count}>{format.number(cards.length)}</span>
      </h2>
      <div class={cx(styles.cards, isLive && styles.plates, isLive && homeStyles.plates)}>
        <VirtualList<SearchCard>
          key={key}
          id={rowOf(kind)}
          label={{ labelledBy: titleId }}
          layout={isLive ? PLATES : POSTERS}
          order={order}
          items={cards}
          itemKey={cardKey}
          Tile={NoTile}
          painted={painted}
          brisk
          onBack={onBack}
          onScrolled={onScrolled}
          onVisible={({ end }) => model.seen(kind, end)}
          {...(styles.viewport === undefined ? {} : { class: styles.viewport })}
        />
      </div>
    </section>
  );
}

/** What a result is, beside the field: the title whole, its year, its account when a twin has its title. */
function Said({ group, index }: { readonly group: ResultGroup; readonly index: number }) {
  const { t } = useTranslator();
  const nickname = useNicknames();
  const twins = useTwins(group.cards);
  const card = group.cards[index];
  if (card === undefined) return null;
  const { item, accountId } = card.sources[0];
  const facts = [
    item.year === undefined ? undefined : String(item.year),
    group.kind === 'live' ? sourcesSaid(card.sources, nickname, t)?.count : undefined,
    twins.has(card.key) ? isolate(nickname(accountId) ?? '') : undefined,
  ].filter((fact) => fact !== undefined && fact !== '');
  return (
    <>
      <ProviderText as="p" text={item.title} class={styles.title} />
      {facts.length > 0 && <p class={styles.facts}>{facts.join(', ')}</p>}
    </>
  );
}

/** Beside the field. It alone renders when the focus moves; the top line's focus leaves it as it is. */
function Wall({ model }: { readonly model: SearchModel }) {
  const { t } = useTranslator();
  const { engine, scoped } = useFocusEngine();
  const at = useStore(engine.focused);
  const groups = useStore(model.groups);
  const text = useStore(model.text);
  const { line } = useStore(model.status);
  const last = useRef<FocusTarget | null>(null);
  if (at?.id.startsWith(scoped('')) === true) last.current = at;
  const group = groups.find(({ kind }) => last.current?.id === scoped(rowOf(kind)));
  return (
    <div class={styles.said}>
      {group !== undefined ? (
        <Said group={group} index={last.current?.index ?? 0} />
      ) : line !== null ? (
        <Status model={model} />
      ) : (
        text === '' && <p class={styles.facts}>{t('search.ok')}</p>
      )}
    </div>
  );
}

/**
 * The keyboard's OK goes to the first result. One that isn't there yet is waited for, as long as nothing
 * else was done: the focus, the text, the keyboard opened again and the clock each end the wait (GO_MS).
 */
function useToFirst(model: SearchModel): () => void {
  const { clock } = useApp();
  const { engine, scoped } = useFocusEngine();
  const groups = useStore(model.groups);
  const until = useRef(0);
  const go = (): boolean => {
    const [first] = model.groups.get();
    if (first === undefined || !model.isAnswered()) return false;
    engine.focus(scoped(rowOf(first.kind)), { index: 0 });
    return true;
  };
  // After the rows have drawn the answer: a row kept from the words before has its new cards by then.
  useLayoutEffect(() => {
    if (until.current === 0) return;
    const isEdited = document.activeElement instanceof HTMLInputElement;
    if (isEdited || clock.monotonic() > until.current || go()) until.current = 0;
  }, [groups]);
  useLayoutEffect(() => {
    const stop = (): void => {
      until.current = 0;
    };
    const stops = [
      model.text.subscribe(stop),
      engine.focused.subscribe((target) => {
        if (target?.id !== scoped(FIELD)) stop();
      }),
    ];
    return () => stops.forEach((each) => each());
  }, [model, engine, scoped]);
  return useCallback(() => {
    if (!go()) until.current = clock.monotonic() + GO_MS;
  }, [model, engine, scoped, clock]);
}

export function TvSearch({ model }: ScreenProps<SearchModel>) {
  const { t } = useTranslator();
  const { engine, scoped } = useFocusEngine();
  const groups = useStore(model.groups);
  const { cards } = useStore(model.view);
  useStage(EDGE);
  useAmong(model);
  const toFirst = useToFirst(model);
  // With nobody among them, what comes is entered at its first row.
  useLayoutEffect(() => {
    if (!model.isAmong()) engine.forget(scoped('results'));
  }, [cards, model, engine, scoped]);
  const onBack = (at: FocusTarget): boolean => {
    if (at.id === scoped(FIELD)) return false;
    engine.focus(scoped(FIELD));
    return true;
  };
  return (
    <div class={styles.page}>
      <h1 class={UTILITY_CLASSES.visuallyHidden}>{t('search.title')}</h1>
      <Found model={model} />
      <FocusZone id="page" layout="column" onBack={onBack}>
        <div class={styles.wall}>
          <div class={styles.field}>
            <SearchField model={model} onSubmitted={toFirst} />
          </div>
          <Wall model={model} />
        </div>
        <FocusZone id="results" layout="column" order={2} class={styles.table}>
          {groups.length === 0 ? (
            <Nothing model={model} part="all" />
          ) : (
            groups.map((group, i) => (
              <Row key={group.kind} model={model} group={group} order={i} onBack={onBack} />
            ))
          )}
        </FocusZone>
      </FocusZone>
    </div>
  );
}
