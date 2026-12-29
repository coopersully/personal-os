import {
  type FinanceMonth,
  type FinanceMonthNote,
  type FinanceMonths,
  type FinanceMonthsAverage,
  financeAboutMoney,
  financeMonthMoney,
  financeMonthName,
  financeMonthsSpan,
  financeMonthWords,
  financeUsualMonthWords,
} from "@personal-os/domain";
import { router, useLocalSearchParams } from "expo-router";
import { type PropsWithChildren, type ReactNode, useState } from "react";
import { Pressable, Text, useWindowDimensions, View } from "react-native";
import Svg, { Rect } from "react-native-svg";
import type { IconName } from "../../components/icons";
import type { PictureProps } from "../../components/picture";
import { picturePalette } from "../../components/picture-palette";
import { PictureScreen } from "../../components/picture-screen";
import { tabular, touchTarget, useTheme } from "../../theme";
import { useCategoryIcon } from "./category-look";
import { MonthLimitDecision } from "./month-limit";
import { openCharges, openMonths, useFinanceMonths } from "./months-data";
import {
  CategoryPicture,
  categoryArtHeight,
  MonthBarsPicture,
  monthsArtHeight,
  monthTone,
  PaychecksPicture,
  paychecksArtHeight,
  WorthPicture,
  worthArtHeight,
} from "./months-picture";
import {
  againstUsual,
  categoryStory,
  chosenMonth,
  isMonthUnknown,
  monthColumns,
  treemap,
} from "./months-shapes";
import { PushedPage } from "./pushed-page";
import {
  IconTile,
  iconTone,
  moneyTone,
  NamedTile,
  SheetNote,
  SheetRow,
  SheetRows,
  SheetSection,
} from "./sheet";
import { financeReads, ReadState, useFinancePageRefresh } from "./ui";

const monthsPage = "/finances/months" as const;
const white = "#ffffff";
/** Rows a page lists before "Show all". */
const firstRows = 8;
const chargesHint = "Tap a month to see its charges.";
const workedOutHint = "Older balances are worked back from your transactions.";

type Totals = { inCents: number; outCents: number; keptCents: number };

/** In, Out and Kept under the words, each with the color it has in the drawing. */
function Figures({ totals, month }: { totals: Totals; month?: string | undefined }) {
  const { inCents, outCents, keptCents } = totals;
  const figures: {
    label: string;
    cents: number;
    colors: string[];
    hint?: string;
    onPress?: () => void;
  }[] = [
    {
      label: "In",
      cents: inCents,
      colors: [monthTone.kept, monthTone.out],
      hint: "Shows where it comes from",
      onPress: () => openMonths({ view: "in", month }),
    },
    {
      label: "Out",
      cents: outCents,
      colors: [monthTone.out],
      hint: "Shows where it goes",
      onPress: () => openMonths({ view: "out", month }),
    },
    keptCents < 0
      ? { label: "Over", cents: -keptCents, colors: [monthTone.over] }
      : { label: "Kept", cents: keptCents, colors: [monthTone.kept] },
  ];
  return (
    <View style={{ flexDirection: "row", gap: 10, marginTop: 14 }}>
      {figures.map(({ label, cents, colors, hint, onPress }) => (
        <Pressable
          key={label}
          accessible
          accessibilityRole={onPress ? "button" : "text"}
          accessibilityLabel={`${label} ${financeMonthMoney(cents)}`}
          accessibilityHint={hint}
          disabled={!onPress}
          onPress={onPress}
          style={({ pressed }) => ({
            flex: 1,
            minHeight: touchTarget,
            opacity: pressed ? 0.7 : 1,
          })}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <View style={{ width: 10, height: 10, borderRadius: 3, overflow: "hidden" }}>
              {colors.map((color) => (
                <View key={color} style={{ flex: 1, backgroundColor: color }} />
              ))}
            </View>
            <Text maxFontSizeMultiplier={1.4} style={{ color: white, fontSize: 14 }}>
              {label}
            </Text>
          </View>
          <Text
            maxFontSizeMultiplier={1.4}
            adjustsFontSizeToFit
            numberOfLines={1}
            style={{
              color: white,
              fontSize: 22,
              lineHeight: 28,
              fontWeight: "700",
              letterSpacing: -0.5,
              ...tabular,
            }}
          >
            {financeMonthMoney(cents)}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

/** The last months of one category, beside its amount. */
export function Spark({
  values,
  picked = null,
}: {
  values: readonly number[];
  /** The month the row is about. Without one, only the unfinished last month is dimmed. */
  picked?: number | null;
}) {
  const t = useTheme();
  const most = Math.max(1, ...values);
  const gap = 2;
  const width = (62 - gap * (values.length - 1)) / values.length;
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg width={62} height={26}>
        {values.map((value, index) => {
          const height = Math.max(3, (Math.max(0, value) / most) * 26);
          const strong = picked === null ? index < values.length - 1 : picked === index;
          return (
            <Rect
              // biome-ignore lint/suspicious/noArrayIndexKey: a bar is its place in the row.
              key={index}
              x={index * (width + gap)}
              y={26 - height}
              width={width}
              height={height}
              rx={2}
              fill={t.finances}
              opacity={strong ? 1 : 0.35}
            />
          );
        })}
      </Svg>
    </View>
  );
}

const noteIcons: Partial<Record<FinanceMonthNote["kind"], [IconName, string]>> = {
  paychecks: ["wallet", moneyTone.green],
  pay_coming: ["wallet", moneyTone.green],
  bills_coming: ["receipt", moneyTone.brown],
  markets: ["finances", moneyTone.teal],
};

function Notes({
  title,
  notes,
  view,
}: {
  title: string;
  notes: readonly FinanceMonthNote[];
  view: FinanceMonths;
}) {
  const categoryIcon = useCategoryIcon();
  if (!notes.length) return null;
  return (
    <SheetSection title={title}>
      <SheetRows>
        {notes.map((note) => {
          const category = [
            ...(view.average?.categories ?? []),
            ...view.months.flatMap((item) => item.categories),
          ].find((row) => row.id === note.categoryId);
          const icon = categoryIcon(category?.name ?? "");
          const [known, tone] = noteIcons[note.kind] ?? [icon, iconTone(icon)];
          const { transactionId, categoryId } = note;
          return (
            <SheetRow
              key={`${note.kind}-${note.title}`}
              title={note.title}
              detail={note.detail}
              leading={<IconTile icon={known} tone={tone} />}
              onPress={
                transactionId
                  ? () =>
                      router.push({
                        pathname: "/finance-transaction",
                        params: { id: transactionId },
                      })
                  : categoryId
                    ? () => openMonths({ view: "category", category: categoryId })
                    : undefined
              }
            />
          );
        })}
      </SheetRows>
    </SheetSection>
  );
}

/** What was kept, and what moved by itself. */
export const worthDetail = (kept: number, markets: number) =>
  `${kept < 0 ? `${financeMonthMoney(-kept)} over` : `${financeMonthMoney(kept)} kept`}, markets ${financeMonthMoney(markets, true)}`;

function WorthRow({ view, item }: { view: FinanceMonths; item: FinanceMonth | null }) {
  const worth = item ? item.netWorth : view.average?.netWorth;
  return (
    <SheetRows>
      <SheetRow
        title="Net worth"
        detail={
          worth
            ? worthDetail(worth.changeCents - worth.marketsCents, worth.marketsCents)
            : "An account’s older balance isn’t known"
        }
        value={worth ? financeMonthMoney(worth.changeCents, true) : undefined}
        leading={<IconTile icon="finances" tone={moneyTone.teal} />}
        onPress={() => openMonths({ view: "worth" })}
      />
    </SheetRows>
  );
}

/** Where the money went, for a usual month or for the one picked. */
function Categories({ view, item }: { view: FinanceMonths; item: FinanceMonth | null }) {
  const categoryIcon = useCategoryIcon();
  const [all, setAll] = useState(false);
  const { average, months } = view;
  const rows = (item ?? average)?.categories.filter((row) => row.cents !== 0) ?? [];
  if (!rows.length) return null;
  const out = average?.outCents ?? 0;
  const usual = new Map(average?.categories.map((row) => [row.id, row.cents]));
  const compared = !!item && !!average && average.months.length > 1 && item.state !== "current";
  const shown = all ? rows : rows.slice(0, firstRows);
  return (
    <SheetSection
      title={item ? "Where it went" : "Where it goes"}
      note={
        !item
          ? "A month"
          : item.state === "current"
            ? "So far"
            : compared
              ? "Against usual"
              : undefined
      }
    >
      <SheetRows>
        {[
          ...shown.map((row) => {
            const icon = categoryIcon(row.name);
            const share = out > 0 ? Math.round((row.cents / out) * 100) : 0;
            return (
              <SheetRow
                key={row.id}
                title={row.name}
                detail={
                  compared
                    ? againstUsual(row.cents, usual.get(row.id) ?? 0)
                    : item
                      ? undefined
                      : `${share < 1 ? "Under 1" : share}% of spending`
                }
                value={financeMonthMoney(row.cents)}
                chart={
                  months.length > 1 && (
                    <Spark
                      values={months.map(
                        (month) =>
                          month.categories.find((category) => category.id === row.id)?.cents ?? 0,
                      )}
                      picked={item ? months.indexOf(item) : null}
                    />
                  )
                }
                leading={<IconTile icon={icon} tone={iconTone(icon)} />}
                accessibilityHint="Shows it month by month"
                onPress={() => openMonths({ view: "category", category: row.id })}
              />
            );
          }),
          ...(rows.length > shown.length
            ? [
                <SheetRow
                  key="all"
                  title={`Show all ${rows.length}`}
                  leading={<IconTile icon="views" tone={moneyTone.gray} />}
                  onPress={() => setAll(true)}
                />,
              ]
            : []),
        ]}
      </SheetRows>
    </SheetSection>
  );
}

const waitingPicture = (failed: boolean, artHeight: number): PictureProps => ({
  palette: failed ? picturePalette.fog : picturePalette.checking,
  waiting: !failed,
  title: failed ? "I couldn’t load your months" : "Adding up your months",
  art: () => null,
  artHeight,
});

/** The page's frame while its months load, and when they don't. */
function MonthsFrame({
  title,
  trailing,
  parent = "/finances",
  picture,
  artHeight,
  children,
}: PropsWithChildren<{
  title: string;
  trailing?: ReactNode;
  parent?: "/finances" | typeof monthsPage;
  /** Null until the months are here. */
  picture: PictureProps | null;
  artHeight: number;
}>) {
  useFinancePageRefresh("Months");
  const query = useFinanceMonths();
  return (
    <PushedPage title={title} parent={parent} {...(trailing ? { trailing } : {})}>
      <PictureScreen
        tabBar={false}
        refreshScope={financeReads}
        picture={picture ?? waitingPicture(query.isError, artHeight)}
      >
        {query.data && picture ? children : <ReadState query={query}>{null}</ReadState>}
      </PictureScreen>
    </PushedPage>
  );
}

/** What a bar says when VoiceOver is on it. */
const barLabel = (item: FinanceMonth) => {
  const name = financeMonthName(item.month);
  if (isMonthUnknown(item) || !item.totals) return `${name}, not complete`;
  const { inCents, outCents, keptCents } = item.totals;
  return `${name}${item.state === "current" ? " so far" : ""}, ${financeMonthMoney(inCents)} in, ${financeMonthMoney(outCents)} out, ${financeMonthMoney(Math.abs(keptCents))} ${keptCents < 0 ? "over" : "kept"}`;
};

function MonthsPage({ first }: { first: string | undefined }) {
  const { data: view } = useFinanceMonths();
  const [picked, setPicked] = useState<string | null>(first ?? null);
  const item = chosenMonth(view, picked ?? undefined);
  const words = view && (item ? financeMonthWords(view, item) : financeUsualMonthWords(view));
  const loading = !!view?.history.loading && !view.average;
  const current = view?.months.at(-1);
  // Until there is a usual month, this one's own numbers stand under the words.
  const totals = item ? item.totals : (view?.average ?? current?.totals);
  const canPick = (view?.months.length ?? 0) > 1 && !loading;
  const picture: PictureProps | null =
    view && words
      ? {
          palette:
            words.tone === "fog" ? picturePalette.fog : picturePalette[item ? "okay" : words.tone],
          title: words.title,
          detail: !item && canPick && view.average ? `${words.detail} Tap a month.` : words.detail,
          actions: totals && view.history.from && (
            <Figures
              totals={totals}
              month={item?.month ?? (view.average ? undefined : current?.month)}
            />
          ),
          art: (height) => (
            <MonthBarsPicture
              months={view.months}
              picked={item?.month ?? null}
              loading={loading}
              height={height}
            />
          ),
          artHeight: monthsArtHeight,
          ...(canPick
            ? {
                spots: (height) =>
                  monthColumns(view.months).map((column, index) => ({
                    id: column.month,
                    label: barLabel(view.months[index] as FinanceMonth),
                    x: column.x - 4,
                    y: 0,
                    width: column.width + 8,
                    height: height - 28,
                    onPress: () => setPicked((now) => (now === column.month ? null : column.month)),
                  })),
              }
            : {}),
        }
      : null;
  // With no average yet the page is about this month.
  const about = item ?? (view && !view.average ? (current ?? null) : null);
  return (
    <MonthsFrame
      title="Months"
      artHeight={monthsArtHeight}
      picture={picture}
      trailing={
        item && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Average"
            accessibilityHint="Shows a usual month again"
            onPress={() => setPicked(null)}
            style={({ pressed }) => ({
              minHeight: touchTarget,
              paddingHorizontal: 16,
              justifyContent: "center",
              borderRadius: touchTarget / 2,
              backgroundColor: "rgba(255,255,255,0.16)",
              opacity: pressed ? 0.7 : 1,
            })}
          >
            <Text
              maxFontSizeMultiplier={1.3}
              style={{ color: white, fontSize: 15, fontWeight: "600" }}
            >
              Average
            </Text>
          </Pressable>
        )
      }
    >
      {view && (
        <>
          {about && (
            <Notes
              title={about.state === "current" ? "Still to come" : "What was different"}
              notes={about.notes}
              view={view}
            />
          )}
          {!!view.history.from && !loading && about?.state !== "unreadable" && (
            <WorthRow view={view} item={about} />
          )}
          <Categories key={about?.month ?? "average"} view={view} item={about} />
          {!about && <Notes title="Worth knowing" notes={view.notes} view={view} />}
        </>
      )}
    </MonthsFrame>
  );
}

const times = (count: number, months: number, one: string) =>
  `${count} ${one}${count === 1 ? "" : "s"}${months > 1 ? ` in ${months} months` : ""}`;

function MoneyInPage({ month }: { month: string | undefined }) {
  const { data: view } = useFinanceMonths();
  const item = chosenMonth(view, month);
  const about: Pick<FinanceMonth, "sources" | "notIncome"> | FinanceMonthsAverage | null =
    item ?? view?.average ?? null;
  const total = item ? item.totals?.inCents : view?.average?.inCents;
  const usual = view?.average?.paychecks;
  const count = view?.average?.months.length ?? 1;
  const picture: PictureProps | null = view
    ? {
        palette: picturePalette.okay,
        title: item
          ? `${financeMonthMoney(total ?? 0)} came in during ${financeMonthName(item.month)}`
          : total === undefined
            ? "Your usual month isn’t ready"
            : `About ${financeAboutMoney(total)} comes in a month`,
        detail:
          usual && usual.count > 0
            ? `Most months it’s ${usual.count === 1 ? "one paycheck" : `${["", "", "two", "three", "four", "five"][usual.count] ?? usual.count} paychecks`}, ${financeMonthMoney(usual.cents)}.`
            : undefined,
        art: (height) => <PaychecksPicture months={view.months} height={height} />,
        artHeight: paychecksArtHeight,
        artLabel: view.months
          .map(
            (row) =>
              `${financeMonthName(row.month)}, ${times(row.paychecks.length, 1, "paycheck")}`,
          )
          .join(". "),
      }
    : null;
  const { paidBackCents = 0, betweenAccountsCents = 0, unsortedCents = 0 } = about?.notIncome ?? {};
  return (
    <MonthsFrame title="In" parent={monthsPage} artHeight={paychecksArtHeight} picture={picture}>
      {!!about?.sources.length && (
        <SheetSection
          title={item ? "Where it came from" : "Where it comes from"}
          note={item ? undefined : "A month"}
        >
          <SheetRows>
            {about.sources.map((source) => (
              <SheetRow
                key={`${source.kind}-${source.name}`}
                title={source.name}
                detail={times(
                  source.count,
                  item ? 1 : count,
                  source.kind === "pay" ? "paycheck" : "deposit",
                )}
                value={financeMonthMoney(source.cents)}
                leading={
                  source.kind === "pay" ? (
                    <IconTile icon="wallet" tone={moneyTone.green} />
                  ) : source.kind === "interest" ? (
                    <IconTile icon="finances" tone={moneyTone.leaf} />
                  ) : (
                    <NamedTile name={source.name} fallback="categoryDollar" />
                  )
                }
              />
            ))}
          </SheetRows>
        </SheetSection>
      )}
      {paidBackCents + betweenAccountsCents + unsortedCents > 0 && (
        <SheetSection title="Not counted as income" note={item ? undefined : "A month"}>
          <SheetRows>
            {[
              ["Paid back to you", "Comes off what you spent", paidBackCents] as const,
              ["Between your accounts", "Your own money, moving", betweenAccountsCents] as const,
              [
                "Other deposits",
                "Money from people, and deposits with no source",
                unsortedCents,
              ] as const,
            ].map(
              ([title, detail, cents]) =>
                cents > 0 && (
                  <SheetRow
                    key={title}
                    title={title}
                    detail={detail}
                    value={financeMonthMoney(cents)}
                    leading={<IconTile icon="refresh" tone={moneyTone.gray} />}
                  />
                ),
            )}
          </SheetRows>
        </SheetSection>
      )}
    </MonthsFrame>
  );
}

const tilesHeight = 310;
/** Smaller tiles than these can't hold their own name. */
const mostTiles = 9;
/** Each category as large as its share. Dark ones are bills, light ones can change. */
function SpendingTiles({
  rows,
}: {
  rows: FinanceMonth["categories"] | FinanceMonthsAverage["categories"];
}) {
  const { width: window } = useWindowDimensions();
  const width = Math.min(window, 560) - 36;
  const spent = rows.filter((row) => row.cents > 0);
  const own = spent.length > mostTiles ? spent.slice(0, mostTiles - 1) : spent;
  const others = spent.slice(own.length);
  const tiles = [
    ...own.map((row) => ({
      id: row.id as string | null,
      name: row.name,
      cents: row.cents,
      bill: row.billCents * 2 >= row.cents,
    })),
    ...(others.length
      ? [
          {
            id: null,
            name: `${others.length} more`,
            cents: others.reduce((sum, row) => sum + row.cents, 0),
            bill: false,
          },
        ]
      : []),
  ].sort((a, b) => b.cents - a.cents);
  const places = treemap(
    tiles.map((tile) => tile.cents),
    { x: 0, y: 0, width, height: tilesHeight },
  );
  return (
    <View style={{ width, height: tilesHeight, marginTop: 16 }}>
      {tiles.map((tile, index) => {
        const place = places[index];
        if (!place) return null;
        const ink = tile.bill ? white : "#0c3626";
        const named = place.width >= 62 && place.height >= 30;
        const room = named && place.height >= 52;
        const { id } = tile;
        return (
          <Pressable
            key={id ?? "more"}
            accessible
            accessibilityRole={id ? "button" : "text"}
            accessibilityLabel={`${tile.name}, ${financeMonthMoney(tile.cents)}${tile.bill ? ", mostly bills" : ""}`}
            disabled={!id}
            onPress={() => id && openMonths({ view: "category", category: id })}
            style={({ pressed }) => ({
              position: "absolute",
              left: place.x,
              top: place.y,
              width: Math.max(2, place.width - 4),
              height: Math.max(2, place.height - 4),
              borderRadius: Math.min(14, place.height / 4, place.width / 4),
              overflow: "hidden",
              paddingHorizontal: place.width >= 120 ? 11 : 9,
              paddingVertical: place.height >= 66 ? 9 : 6,
              backgroundColor: tile.bill ? "#0c4a30" : "#c9f5d9",
              opacity: pressed ? 0.8 : 1,
            })}
          >
            {named && (
              <Text
                adjustsFontSizeToFit
                maxFontSizeMultiplier={1.2}
                minimumFontScale={0.8}
                numberOfLines={1}
                style={{
                  color: ink,
                  fontSize: place.width >= 120 ? 14 : 13,
                  lineHeight: 17,
                  fontWeight: "600",
                }}
              >
                {tile.name}
              </Text>
            )}
            {room && (
              <Text
                maxFontSizeMultiplier={1.2}
                numberOfLines={1}
                style={{ color: ink, fontSize: 14, lineHeight: 18, ...tabular }}
              >
                {financeMonthMoney(tile.cents)}
              </Text>
            )}
          </Pressable>
        );
      })}
    </View>
  );
}

function MoneyOutPage({ month }: { month: string | undefined }) {
  const { data: view } = useFinanceMonths();
  const item = chosenMonth(view, month);
  const totals = item ? item.totals : view?.average;
  const rows = (item ?? view?.average)?.categories ?? [];
  const bold = (cents: number) => (
    <Text style={{ fontWeight: "700" }}>{financeMonthMoney(cents)}</Text>
  );
  const picture: PictureProps | null = view
    ? {
        palette: picturePalette.okay,
        title: !totals
          ? "Your usual month isn’t ready"
          : item
            ? `${financeMonthMoney(totals.outCents)} went out in ${financeMonthName(item.month)}`
            : `About ${financeAboutMoney(totals.outCents)} goes out a month`,
        detail: totals && totals.billsCents > 0 && (
          <>
            {bold(totals.billsCents)}
            {item ? " was bills. " : " is bills. "}
            {bold(totals.outCents - totals.billsCents)}
            {item ? " was up to you." : " is up to you."}
          </>
        ),
        actions: totals && <SpendingTiles rows={rows} />,
        art: null,
        artHeight: 30,
      }
    : null;
  return (
    <MonthsFrame title="Out" parent={monthsPage} artHeight={300} picture={picture}>
      {view && <Categories view={view} item={item} />}
      {view && item && (
        <SheetRows>
          <SheetRow
            title={`See ${financeMonthName(item.month)}’s charges`}
            leading={<IconTile icon="receipt" tone={moneyTone.gray} />}
            onPress={() => openCharges(view, item)}
          />
        </SheetRows>
      )}
    </MonthsFrame>
  );
}

function CategoryPage({ id }: { id: string }) {
  const categoryIcon = useCategoryIcon();
  const { data: view } = useFinanceMonths();
  const story = view && categoryStory(view, id);
  const icon = categoryIcon(story?.name ?? "");
  const row =
    view?.average?.categories.find((item) => item.id === id) ??
    view?.months.flatMap((item) => item.categories).find((item) => item.id === id);
  // Every stored category behind the row, so the charges it opens add up to the bar.
  const ids = [
    ...new Set(
      view?.months.flatMap(
        (item) => item.categories.find((category) => category.id === id)?.categoryIds ?? [],
      ),
    ),
  ];
  const picture: PictureProps | null = view
    ? story
      ? {
          palette: picturePalette.okay,
          title: story.title,
          detail: story.detail,
          art: (height) => (
            <CategoryPicture id={id} months={view.months} values={story.values} height={height} />
          ),
          artHeight: categoryArtHeight,
          spots: (height) =>
            monthColumns(view.months).flatMap((column, index) => {
              const item = view.months[index] as FinanceMonth;
              const value = story.values[index];
              return value
                ? [
                    {
                      id: column.month,
                      label: `${financeMonthName(item.month)}, ${financeMonthMoney(value)}. See the charges`,
                      x: column.x - 4,
                      y: 0,
                      width: column.width + 8,
                      height: height - 28,
                      onPress: () => openCharges(view, item, ids),
                    },
                  ]
                : [];
            }),
        }
      : {
          palette: picturePalette.fog,
          title: "Nothing here now",
          detail: "This category has no spending in these months.",
          art: null,
          artHeight: 80,
        }
    : null;
  const span = view?.average ? financeMonthsSpan(view.average.months) : undefined;
  return (
    <MonthsFrame
      title={story?.name ?? "Category"}
      parent={monthsPage}
      artHeight={categoryArtHeight}
      picture={picture}
    >
      {view?.average && story && row && (
        <MonthLimitDecision
          name={row.name}
          categoryIds={ids}
          values={view.months
            .filter((item) => view.average?.months.includes(item.month))
            .map((item) => item.categories.find((category) => category.id === id)?.cents ?? 0)}
        />
      )}
      {story?.shops && (
        <SheetSection title={story.shops.title} note={story.shops.change ? span : "A month"}>
          <SheetRows>
            {story.shops.rows.map((shop) => (
              <SheetRow
                key={shop.name}
                title={shop.name}
                detail={shop.detail}
                value={financeMonthMoney(shop.cents, story.shops?.change)}
                leading={<IconTile icon={icon} tone={iconTone(icon)} />}
              />
            ))}
          </SheetRows>
        </SheetSection>
      )}
      {!!story && <SheetNote>{chargesHint}</SheetNote>}
    </MonthsFrame>
  );
}

function Key({ color, label }: { color: string; label: string }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
      <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: color }} />
      <Text maxFontSizeMultiplier={1.4} style={{ color: white, fontSize: 14 }}>
        {label}
      </Text>
    </View>
  );
}

function NetWorthPage() {
  const { data: view } = useFinanceMonths();
  const known = view?.months.filter((item) => item.netWorth) ?? [];
  const usual = view?.average?.netWorth;
  const now = view?.months.at(-1)?.netWorth;
  const last = known.at(-1);
  const kept = usual ? usual.changeCents - usual.marketsCents : 0;
  const picture: PictureProps | null = !view
    ? null
    : !last?.netWorth
      ? {
          palette: picturePalette.ground,
          title: "Not enough balances yet",
          detail:
            "A month needs every account’s balance at its start and its end. nohmi records them from now on.",
          art: null,
          artHeight: 80,
        }
      : {
          palette: picturePalette.ground,
          title: usual
            ? `Your net worth ${usual.changeCents < 0 ? "falls" : "grows"} about ${financeAboutMoney(Math.abs(usual.changeCents))} a month`
            : `Net worth is ${last.netWorth.changeCents < 0 ? "down" : "up"} ${financeMonthMoney(Math.abs(last.netWorth.changeCents))} ${last.state === "current" ? "so far this month" : `in ${financeMonthName(last.month)}`}`,
          detail: [
            `${financeMonthMoney(last.netWorth.endCents)} ${now ? "today" : `at the end of ${financeMonthName(last.month)}`}.`,
            usual &&
              usual.changeCents > 0 &&
              (kept >= usual.marketsCents
                ? "Most of the growth is saving."
                : "Most of the growth is markets."),
          ]
            .filter(Boolean)
            .join(" "),
          actions: (
            <View style={{ flexDirection: "row", gap: 14, marginTop: 12 }}>
              <Key color={monthTone.kept} label="You kept" />
              <Key color={monthTone.markets} label="Markets" />
            </View>
          ),
          art: (height) => <WorthPicture months={view.months} height={height} />,
          artHeight: worthArtHeight,
        };
  return (
    <MonthsFrame title="Net worth" parent={monthsPage} artHeight={worthArtHeight} picture={picture}>
      <SheetRows>
        {known
          .toReversed()
          .map(
            (item) =>
              item.netWorth && (
                <SheetRow
                  key={item.month}
                  title={`${financeMonthName(item.month)}${item.state === "current" ? " so far" : ""}`}
                  detail={worthDetail(
                    item.netWorth.changeCents - item.netWorth.marketsCents,
                    item.netWorth.marketsCents,
                  )}
                  value={financeMonthMoney(item.netWorth.changeCents, true)}
                />
              ),
          )}
      </SheetRows>
      {known.some((item) => item.netWorth?.workedOut) && <SheetNote>{workedOutHint}</SheetNote>}
      <SheetRows>
        <SheetRow
          title="See your accounts"
          leading={<IconTile icon="wallet" tone={moneyTone.teal} />}
          onPress={() => router.navigate("/finances/accounts")}
        />
      </SheetRows>
    </MonthsFrame>
  );
}

/** Months on iPhone, and the pages its numbers open. */
export function MonthsPhone() {
  const { view, month, category } = useLocalSearchParams<{
    view?: string;
    month?: string;
    category?: string;
  }>();
  if (view === "in") return <MoneyInPage month={month} />;
  if (view === "out") return <MoneyOutPage month={month} />;
  if (view === "category" && category) return <CategoryPage id={category} />;
  if (view === "worth") return <NetWorthPage />;
  return <MonthsPage first={month} />;
}
