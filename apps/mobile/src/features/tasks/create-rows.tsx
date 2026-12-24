import { useState } from "react";
import { Text, TextInput, type TextInputProps, View } from "react-native";
import type { IconName } from "../../components/icons";
import { spacing, tabular, useTheme } from "../../theme";
import { DateField } from "./date-field";
import { goalDay } from "./goal-logic";
import { chipWrap, PageChip, PageRow, Patch } from "./page-parts";

/** The quiet patch of a row whose icon only says what it is. */
export const rowGray = "#55555c";

/** A row that opens the calendar under itself. */
export function DateRow({
  label,
  icon,
  color = rowGray,
  value,
  today,
  onChange,
}: {
  label: string;
  icon: IconName;
  color?: string;
  value: string | null;
  today: string;
  onChange: (value: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <View>
      <PageRow
        action
        title={label}
        leading={<Patch icon={icon} color={color} />}
        value={value ? goalDay(value, today) : "Any time"}
        onPress={() => setOpen(!open)}
      />
      {open && (
        <DateField
          dateOnly
          open
          label="Date"
          value={value}
          onChange={onChange}
          onClose={() => setOpen(false)}
        />
      )}
    </View>
  );
}

/** A row that opens its few choices under itself. */
export function ChoiceRow({
  label,
  icon,
  color = rowGray,
  detail,
  value,
  options,
  onChange,
}: {
  label: string;
  icon: IconName;
  color?: string;
  detail?: string;
  value: string;
  options: readonly { value: string; label: string }[];
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <View>
      <PageRow
        action
        title={label}
        detail={detail}
        leading={<Patch icon={icon} color={color} />}
        value={options.find((option) => option.value === value)?.label}
        onPress={() => setOpen(!open)}
      />
      {open && (
        <View style={[chipWrap, { paddingHorizontal: spacing.lg, paddingBottom: spacing.lg }]}>
          {options.map((option) => (
            <PageChip
              key={option.value}
              raised
              label={option.label}
              on={option.value === value}
              onPress={() => {
                onChange(option.value);
                setOpen(false);
              }}
            />
          ))}
        </View>
      )}
    </View>
  );
}

/** A row whose value is typed in place. */
export function InputRow({
  label,
  icon,
  color = rowGray,
  before,
  ...props
}: TextInputProps & {
  label: string;
  icon: IconName;
  color?: string;
  /** Stands before what is typed, such as a currency sign. */
  before?: string | undefined;
}) {
  const t = useTheme();
  const text = { color: t.ink, fontSize: 16, ...tabular };
  return (
    <View
      style={{
        minHeight: 60,
        flexDirection: "row",
        alignItems: "center",
        gap: spacing.md,
        paddingHorizontal: spacing.lg,
        paddingVertical: spacing.md,
      }}
    >
      <Patch icon={icon} color={color} />
      <Text style={{ color: t.ink, fontSize: 16, fontWeight: "500" }}>{label}</Text>
      <View style={{ flex: 1, flexDirection: "row", justifyContent: "flex-end" }}>
        {!!before && !!props.value && <Text style={text}>{before}</Text>}
        <TextInput
          accessibilityLabel={label}
          placeholderTextColor={t.secondary}
          {...props}
          style={{ ...text, minWidth: 40, flexShrink: 1, padding: 0, textAlign: "right" }}
        />
      </View>
    </View>
  );
}
