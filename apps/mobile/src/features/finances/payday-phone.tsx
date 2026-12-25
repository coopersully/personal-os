import { financeGlanceDayWords } from "@personal-os/domain";
import { Pressable, Text, View } from "react-native";
import { PictureScreen } from "../../components/picture-screen";
import { useTheme } from "../../theme";
import { DecisionStack } from "../decisions/decision-stack";
import { paydayCards, paydayMoney, wholeDollars } from "../decisions/payday-cards";
import { useUpcoming } from "./data";
import {
  count,
  holdingWords,
  nothingToAsk,
  PaycheckQuestion,
  paydayPicture,
  paydayWords,
  skippedGoals,
  usePaydayChanges,
} from "./payday";
import { formatLocalDate } from "./presentation";
import { runwayBills } from "./runway";
import {
  CheckTile,
  IconTile,
  moneyTone,
  NamedTile,
  SheetNote,
  SheetRow,
  SheetRows,
  SheetSection,
} from "./sheet";
import { financeReads, ReadState, useFinancePageRefresh } from "./ui";
import { useUpcomingCategories } from "./upcoming-category";

type Payday = NonNullable<ReturnType<typeof usePaydayChanges>["query"]["data"]>;

/** What this paycheck already covers. It is said only while the money left really does cover it. */
function Covered({ data }: { data: Payday }) {
  const upcoming = useUpcoming();
  const undated = !!upcoming.data?.unavailableSources.some(
    ({ source }) => source.kind === "obligation",
  );
  const obligations = useUpcomingCategories(undated);
  const { nextPayday, safeToSpendCents: left, billsBeforePaydayCents: due, asOf } = data;
  if (left === null || due === null || !nextPayday) return null;
  const next = paydayWords(data, nextPayday);
  if (left < 0)
    return (
      <SheetRows>
        <SheetRow
          title={`Short before ${next}`}
          detail={data.heldCents ? "After bills and what you’re holding" : "After bills"}
          value={wholeDollars(-left)}
          leading={<IconTile icon="attention" tone={moneyTone.gold} />}
        />
      </SheetRows>
    );
  const bills = upcoming.data
    ? runwayBills(upcoming.data, obligations.data, { today: asOf, until: nextPayday })
    : [];
  const [largest] = [...bills].sort((a, b) => b.cents - a.cents);
  const others = (data.billsBeforePaydayCount ?? 0) - (largest ? 1 : 0);
  const rest = due - (largest?.cents ?? 0);
  const days = Math.round((Date.parse(nextPayday) - Date.parse(asOf)) / 86_400_000);
  const each = days > 1 ? Math.floor(left / days / 100) * 100 : 0;
  return (
    <SheetRows>
      {largest && (
        <SheetRow
          title={`${largest.name} is covered`}
          detail={`${wholeDollars(largest.cents)} goes out ${financeGlanceDayWords(largest.date, asOf)}`}
          leading={<CheckTile />}
        />
      )}
      {others > 0 && rest > 0 && (
        <SheetRow
          title={
            largest
              ? `${count(others, "more bill")} ${others === 1 ? "is" : "are"} covered`
              : `${count(others, "bill")} ${others === 1 ? "is" : "are"} covered`
          }
          detail={`${wholeDollars(rest)} before ${next}`}
          leading={<CheckTile />}
        />
      )}
      {left > 0 && (
        <SheetRow
          title="Everyday money is set"
          detail={
            each
              ? `${wholeDollars(each)} a day until ${next}`
              : `${wholeDollars(left)} until ${next}`
          }
          leading={<CheckTile />}
        />
      )}
    </SheetRows>
  );
}

function Pill({
  label,
  accessibilityLabel,
  main = false,
  disabled,
  onPress,
}: {
  label: string;
  accessibilityLabel: string;
  main?: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={{
        flex: 1,
        minHeight: 44,
        alignItems: "center",
        justifyContent: "center",
        borderRadius: 22,
        backgroundColor: main ? t.finances : t.canvas,
        opacity: disabled ? 0.5 : 1,
      }}
    >
      <Text
        maxFontSizeMultiplier={1.6}
        style={{ color: main ? t.white : t.ink, fontSize: 15, fontWeight: "600" }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

/** Payday on iPhone: the sun, one question per goal, and what the paycheck already covers. */
export function PaydayPhone({ tabBar = false }: { tabBar?: boolean }) {
  useFinancePageRefresh("Payday");
  const { query, owner, busy, moved, askAgain, decide } = usePaydayChanges();
  const { data } = query;
  const skipped = data ? skippedGoals(data) : [];
  return (
    <PictureScreen
      picture={paydayPicture(data, query.isError)}
      refreshScope={financeReads}
      tabBar={tabBar}
    >
      <ReadState query={query}>
        {data && (
          <>
            <PaycheckQuestion />
            <DecisionStack decisions={paydayCards(owner, data)} decide={decide} />
            <Covered data={data} />
            {data.state === "ready" && !data.decisions.length && !data.holds.length && (
              <SheetNote>{nothingToAsk(data)}</SheetNote>
            )}
            {data.holds.length > 0 && (
              <SheetSection title="Holding">
                <SheetRows>
                  {data.holds.map((hold) => (
                    <View key={hold.id}>
                      <SheetRow
                        title={hold.goalName}
                        detail={`Until ${formatLocalDate(hold.untilDate)}`}
                        value={wholeDollars(hold.amountCents)}
                        leading={<NamedTile name={hold.goalName} fallback="target" />}
                      />
                      <View
                        style={{
                          flexDirection: "row",
                          gap: 10,
                          paddingHorizontal: 16,
                          paddingBottom: 12,
                        }}
                      >
                        <Pill
                          label="Stop holding"
                          accessibilityLabel={`Stop holding for ${hold.goalName}`}
                          disabled={busy}
                          onPress={() =>
                            void askAgain(hold, `No longer holding for ${hold.goalName}`)
                          }
                        />
                        <Pill
                          main
                          label="I moved it"
                          accessibilityLabel={`I moved the money for ${hold.goalName}`}
                          disabled={busy}
                          onPress={() => void moved(hold)}
                        />
                      </View>
                    </View>
                  ))}
                </SheetRows>
                <SheetNote>{holdingWords}</SheetNote>
              </SheetSection>
            )}
            {skipped.length > 0 && (
              <SheetSection title="Skipped">
                <SheetRows>
                  {skipped.map((row) => (
                    <SheetRow
                      key={row.id}
                      title={row.goalName}
                      detail={paydayMoney(row.amountCents)}
                      value="Ask again"
                      leading={<NamedTile name={row.goalName} fallback="target" />}
                      onPress={() =>
                        void askAgain(row, `${row.goalName} is back in your questions`)
                      }
                    />
                  ))}
                </SheetRows>
              </SheetSection>
            )}
          </>
        )}
      </ReadState>
    </PictureScreen>
  );
}
