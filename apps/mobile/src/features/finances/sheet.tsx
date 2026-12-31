import { type AppearanceIcon, suggestAppearanceIcon } from "@personal-os/domain";
import { Children, isValidElement, type PropsWithChildren, type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { useHoldMenu } from "../../components/hold-menu";
import { Icon, type IconName } from "../../components/icons";
import { MeterFill } from "../../components/motion";
import type { RowAction } from "../../components/row-action-button";
import { RowPressable } from "../../components/row-pressable";
import { Screen } from "../../components/screen";
import { tabular, touchTarget, useTheme, withAlpha, workspaceColor } from "../../theme";
import { lookIcons } from "../appearance/record-icon";

/** The sheet under each Finances drawing on iPhone: headings, grouped rows and quiet notes. */
export function SheetSection({
  title,
  note,
  action,
  children,
}: PropsWithChildren<{
  title: string;
  /** What the amounts under it are, opposite the title: "A month". */
  note?: string | undefined;
  action?: { label: string; accessibilityLabel?: string; onPress: () => void } | undefined;
}>) {
  const t = useTheme();
  return (
    <View style={{ gap: 10 }}>
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          columnGap: 12,
        }}
      >
        <Text
          accessibilityRole="header"
          style={{ color: t.ink, fontSize: 20, fontWeight: "700", letterSpacing: -0.3 }}
        >
          {title}
        </Text>
        {!!note && <Text style={{ color: t.secondary, fontSize: 15 }}>{note}</Text>}
        {action && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={action.accessibilityLabel ?? action.label}
            onPress={action.onPress}
            // Full-height target without pushing the heading apart from its rows.
            style={{ minHeight: touchTarget, marginVertical: -10, justifyContent: "center" }}
          >
            <Text style={{ color: t.secondary, fontSize: 15 }}>{action.label}</Text>
          </Pressable>
        )}
      </View>
      {children}
    </View>
  );
}

/** A plain page under the shared detail header, which already carries its title. */
export function SheetPage({ children }: PropsWithChildren) {
  return (
    <Screen chrome tabBar refreshScope={["finances"]}>
      <View style={{ gap: 16, paddingTop: 8 }}>{children}</View>
    </Screen>
  );
}

/** One rounded group of rows with a hairline between them. */
export function SheetRows({ children }: PropsWithChildren) {
  const t = useTheme();
  const rows = Children.toArray(children).filter(isValidElement);
  if (!rows.length) return null;
  return (
    <View style={{ borderRadius: 20, overflow: "hidden", backgroundColor: t.surface }}>
      {rows.map((row, index) => (
        <View
          key={row.key}
          style={index ? { borderTopWidth: 1, borderTopColor: t.line } : undefined}
        >
          {row}
        </View>
      ))}
    </View>
  );
}

/** The white glyph on its own color, the way every money row starts. */
export function IconTile({ icon, tone }: { icon: IconName; tone: string }) {
  return (
    <View
      style={{
        width: 36,
        height: 36,
        borderRadius: 11,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: tone,
      }}
    >
      <Icon name={icon} size={19} color="#ffffff" />
    </View>
  );
}

/** The round check in front of something already taken care of. */
export function CheckTile() {
  return (
    <View
      style={{
        width: 24,
        height: 24,
        borderRadius: 12,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: moneyTone.green,
      }}
    >
      <Icon name="save" size={14} color="#ffffff" />
    </View>
  );
}

export function SheetRow({
  title,
  detail,
  value,
  income = false,
  leading,
  chart,
  progress,
  accessibilityLabel,
  accessibilityHint,
  onPress,
  hold,
}: {
  title: string;
  detail?: string | null | undefined;
  value?: string | undefined;
  /** Money coming in reads green, with its plus sign. */
  income?: boolean;
  leading?: ReactNode;
  /** A small drawing beside the amount, such as the last months. */
  chart?: ReactNode;
  /** 0 to 1, drawn as a bar under the title. */
  progress?: number | undefined;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  onPress?: (() => void) | undefined;
  /** Pressing and holding the row, or right-clicking it, opens these. */
  hold?: readonly RowAction[] | undefined;
}) {
  const t = useTheme();
  const { props: holding, menu, held } = useHoldMenu(title, hold);
  const body = (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        minHeight: 60,
        paddingVertical: 12,
        paddingHorizontal: 16,
      }}
    >
      {leading}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ color: t.ink, fontSize: 16, lineHeight: 21, fontWeight: "500" }}>
          {title}
        </Text>
        {progress !== undefined && (
          <View
            style={{
              height: 6,
              borderRadius: 3,
              overflow: "hidden",
              marginVertical: 4,
              backgroundColor: withAlpha(t.ink, 0.1),
            }}
          >
            <MeterFill
              percent={progress * 100}
              style={{ height: 6, borderRadius: 3, backgroundColor: t.finances }}
            />
          </View>
        )}
        {!!detail && (
          <Text style={{ color: t.secondary, fontSize: 13, lineHeight: 17 }}>{detail}</Text>
        )}
      </View>
      {chart}
      {!!value && (
        <Text
          style={{
            ...tabular,
            // Under a drawing every amount ends and starts in line with the next.
            ...(chart ? { minWidth: 58, textAlign: "right" } : {}),
            color: income ? workspaceColor(t, "finances") : t.ink,
            fontSize: 16,
            flexShrink: 0,
            maxWidth: "45%",
          }}
        >
          {value}
        </Text>
      )}
    </View>
  );
  if (!onPress) return body;
  return (
    <>
      <RowPressable
        {...holding}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        accessibilityHint={accessibilityHint}
        onPress={onPress}
        style={({ pressed }) => (pressed || held ? { backgroundColor: t.pressed } : undefined)}
      >
        {body}
      </RowPressable>
      {menu}
    </>
  );
}

/** Small print under a group. */
export function SheetNote({ children }: PropsWithChildren) {
  const t = useTheme();
  return <Text style={{ color: t.secondary, fontSize: 13, lineHeight: 18 }}>{children}</Text>;
}

/** A sentence that opens with an amount sets that amount in bold. */
export function Words({ children }: { children: ReactNode }) {
  const [amount] = (typeof children === "string" && /^\$[\d,]+/.exec(children)) || [];
  if (!amount) return children;
  return (
    <>
      <Text style={{ fontWeight: "700" }}>{amount}</Text>
      {String(children).slice(amount.length)}
    </>
  );
}

/** Tile colors with enough contrast for a white glyph in light and dark. */
export const moneyTone = {
  green: "#007f3d",
  leaf: "#157a49",
  brown: "#89501b",
  gold: "#a87400",
  purple: "#7a3b9c",
  blue: "#005be6",
  teal: "#1d5f73",
  gray: "#55555c",
  rose: "#a83a5b",
};
const toneByIcon: Partial<Record<IconName, string>> = {
  coffee: moneyTone.brown,
  categoryDining: moneyTone.brown,
  bolt: moneyTone.brown,
  categoryTransport: moneyTone.gold,
  repair: moneyTone.gold,
  categoryTravel: moneyTone.blue,
  phone: moneyTone.blue,
  globe: moneyTone.blue,
  categoryEntertainment: moneyTone.purple,
  music: moneyTone.purple,
  game: moneyTone.purple,
  receipt: moneyTone.purple,
  categoryEducation: moneyTone.teal,
  shield: moneyTone.teal,
  categorySparkles: moneyTone.teal,
  categoryGift: moneyTone.rose,
  categoryHealth: moneyTone.rose,
  heart: moneyTone.rose,
  shopping: moneyTone.rose,
  categoryMerchant: moneyTone.rose,
  home: moneyTone.leaf,
  categoryCircleHelp: moneyTone.gray,
  categoryTags: moneyTone.gray,
};
export const iconTone = (icon: IconName) => toneByIcon[icon] ?? moneyTone.green;

/** Bills the shared icon words don't cover, by the word that names them. */
const billIcons: [RegExp, IconName][] = [
  [/\b(electric|electricity|power|energy|utilit(y|ies))\b/i, "bolt"],
  [/\binsurance\b/i, "shield"],
  [/\b(internet|wifi|broadband)\b/i, "globe"],
  [/\b(phone|mobile|wireless)\b/i, "phone"],
  [/\b(rent|mortgage)\b/i, "home"],
];

/** The icon a bill, account or goal's own name brings to mind, or the given one. */
export function namedIcon(name: string, fallback: IconName): IconName {
  const known = billIcons.find(([words]) => words.test(name))?.[1];
  if (known) return known;
  const suggested: AppearanceIcon | null = suggestAppearanceIcon(name);
  return suggested ? lookIcons[suggested] : fallback;
}

/** A tile for a named record: its suggested icon on that icon's color. */
export function NamedTile({ name, fallback }: { name: string; fallback: IconName }) {
  const icon = namedIcon(name, fallback);
  return <IconTile icon={icon} tone={iconTone(icon)} />;
}

/** A row's own action, under it. */
export function Pill({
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
