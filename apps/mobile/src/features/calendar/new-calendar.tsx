import type { AppearanceIcon } from "@personal-os/domain";
import { Pressable, Text, TextInput, View } from "react-native";
import { Icon } from "../../components/icons";
import { useTheme, withAlpha } from "../../theme";
import type { RecordLook } from "../appearance/data";
import { lookIcon, lookIcons } from "../appearance/record-icon";
import { PhonePage } from "../settings/phone-page";
import { BottomRight, CalendarPill } from "./phone-parts";

const icons: AppearanceIcon[] = [
  "home",
  "briefcase",
  "car",
  "groceries",
  "coffee",
  "exercise",
  "heart",
  "education",
  "travel",
  "music",
  "gift",
  "star",
  "entertainment",
  "people",
];
const colors = [
  ["#b8480b", "Orange"],
  ["#a06a00", "Gold"],
  ["#007f3d", "Green"],
  ["#0b7a86", "Teal"],
  ["#005be6", "Blue"],
  ["#7928ff", "Purple"],
  ["#d4005a", "Pink"],
  ["#55555c", "Gray"],
] as const;
/** What a new calendar is until another color is chosen. */
export const newCalendarColor = "#005be6";

/** A new calendar on iPhone: it already looks the way it will on the calendar while you make it. */
export function NewCalendarPage({
  name,
  onName,
  look,
  disabled,
  canCreate,
  onCreate,
}: {
  name: string;
  onName: (name: string) => void;
  look: RecordLook;
  disabled: boolean;
  canCreate: boolean;
  onCreate: () => void;
}) {
  const t = useTheme();
  const color = look.look.color ?? newCalendarColor;
  const icon = lookIcon(look.look, name, "calendar");
  const label = (words: string) => (
    <Text
      accessibilityRole="header"
      style={{ color: t.secondary, fontSize: 14, fontWeight: "500" }}
    >
      {words}
    </Text>
  );
  return (
    <View style={{ flex: 1 }}>
      <PhonePage>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 14,
            padding: 18,
            borderRadius: 24,
            backgroundColor: withAlpha(color, 0.14),
          }}
        >
          <View
            style={{
              width: 64,
              height: 64,
              borderRadius: 20,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: color,
            }}
          >
            <Icon name={icon} size={32} color={t.white} />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <TextInput
              accessibilityLabel="Calendar name"
              value={name}
              onChangeText={onName}
              placeholder="Name"
              placeholderTextColor={t.secondary}
              selectionColor={color}
              maxLength={120}
              maxFontSizeMultiplier={1.6}
              editable={!disabled}
              autoFocus
              style={{ color: t.ink, fontSize: 24, fontWeight: "700", minHeight: 32, padding: 0 }}
            />
            {!!look.look.description && (
              <Text style={{ color: t.secondary, fontSize: 15 }}>{look.look.description}</Text>
            )}
          </View>
        </View>
        {label("Description")}
        <TextInput
          accessibilityLabel="Description"
          value={look.look.description ?? ""}
          onChangeText={(description) => void look.change({ description: description || null })}
          placeholder="What it’s for"
          placeholderTextColor={t.secondary}
          maxLength={200}
          editable={!disabled}
          style={{
            minHeight: 46,
            paddingHorizontal: 16,
            paddingVertical: 10,
            borderRadius: 18,
            backgroundColor: t.surface,
            color: t.ink,
            fontSize: 16,
          }}
        />
        {label("Icon")}
        <View accessibilityRole="radiogroup" style={{ gap: 8 }}>
          {[icons.slice(0, 7), icons.slice(7)].map((row) => (
            <View key={row[0]} style={{ flexDirection: "row", gap: 8 }}>
              {row.map((choice) => {
                const on = lookIcons[choice] === icon;
                return (
                  <Pressable
                    key={choice}
                    accessibilityRole="radio"
                    accessibilityLabel={choice}
                    accessibilityState={{ checked: on, disabled }}
                    disabled={disabled}
                    onPress={() => void look.change({ icon: choice })}
                    hitSlop={{ top: 1, bottom: 1 }}
                    style={{
                      flex: 1,
                      height: 42,
                      borderRadius: 13,
                      alignItems: "center",
                      justifyContent: "center",
                      backgroundColor: on ? color : t.surface,
                    }}
                  >
                    <Icon
                      name={lookIcons[choice]}
                      size={20}
                      filled={on}
                      color={on ? t.white : t.ink}
                    />
                  </Pressable>
                );
              })}
            </View>
          ))}
        </View>
        {label("Color")}
        <View
          accessibilityRole="radiogroup"
          style={{ flexDirection: "row", justifyContent: "space-between" }}
        >
          {colors.map(([value, words]) => (
            <Pressable
              key={value}
              accessibilityRole="radio"
              accessibilityLabel={words}
              accessibilityState={{ checked: value === color, disabled }}
              disabled={disabled}
              onPress={() => void look.change({ color: value })}
              style={{ width: 40, height: 44, alignItems: "center", justifyContent: "center" }}
            >
              <View
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 20,
                  alignItems: "center",
                  justifyContent: "center",
                  borderWidth: value === color ? 2 : 0,
                  borderColor: t.ink,
                }}
              >
                <View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: value }} />
              </View>
            </Pressable>
          ))}
        </View>
        {/* Room for the button over the end of the page. */}
        <View style={{ height: 64 }} />
      </PhonePage>
      {/* Placed from the screen's edge, so it sits just above the keyboard however the page came up. */}
      <BottomRight>
        <CalendarPill
          label="Create calendar"
          disabled={disabled || !canCreate}
          onPress={onCreate}
        />
      </BottomRight>
    </View>
  );
}
