import {
  type AppearanceIcon,
  appearanceIcons,
  searchAppearanceIcons,
  suggestAppearanceIcon,
} from "@personal-os/domain";
import { type ReactNode, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { formRow, insetRow } from "../../components/forms/form-row";
import { Field, FormBody, SearchField, Section } from "../../components/forms/form-rows";
import { FormSave, FormSaveSpace } from "../../components/forms/form-save";
import { Icon, type IconName } from "../../components/icons";
import { Modal } from "../../components/modal";
import { SettingDetail, SettingLabel } from "../../components/settings-row-content";
import { SheetHeader } from "../../components/sheet-header";
import { spacing, touchTarget, useTheme } from "../../theme";
import { listTint } from "../tasks/list-presentation";
import type { Look, RecordLook } from "./data";
import { DoneFade } from "./done-fade";
import { lookColors } from "./look-colors";
import { lookIcon, lookIcons, RecordIcon } from "./record-icon";

type Props = {
  record: RecordLook;
  /** The record's name as typed. It heads the preview and suggests an icon. */
  name: string;
  fallback: IconName;
  shape?: "round" | "square";
  /** What the icon and color are before the person chooses, when the record already has some. */
  standard?: { icon?: IconName; color?: string | null };
  /** Shows a description, for records that have no description of their own. */
  describe?: string;
  /** Leaves the color out, for a record whose color is chosen elsewhere. */
  colorless?: boolean;
  disabled?: boolean;
};

const shown = ({ record: { look }, name, fallback, standard, colorless }: Props) => ({
  icon: look.icon || !standard?.icon ? lookIcon(look, name, fallback) : standard.icon,
  color: (colorless ? null : look.color) ?? standard?.color ?? null,
});

/** The record's icon at the start of its name. Tapping it opens the icon and color sheet. */
export function LookButton({
  children,
  ...props
}: Props & {
  /** Draws the button another way, such as the large icon on a new record's preview. */
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Choose icon and color"
        accessibilityState={{ disabled: !!props.disabled }}
        disabled={props.disabled}
        onPress={() => setOpen(true)}
        style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
      >
        {children ?? <RecordIcon {...shown(props)} shape={props.shape} size={touchTarget} />}
      </Pressable>
      {open && <LookSheet {...props} onClose={() => setOpen(false)} />}
    </>
  );
}

/** The same sheet, opened from a row in a form that has no large name field. */
export function LookRow({
  inset = true,
  ...props
}: Props & {
  /** False inside a card that already pads its sides. */
  inset?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const label = props.colorless ? "Icon" : "Icon and color";
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled: !!props.disabled }}
        disabled={props.disabled}
        onPress={() => setOpen(true)}
        style={({ pressed }) => [
          inset ? formRow : insetRow,
          { opacity: props.disabled || pressed ? 0.6 : 1 },
        ]}
      >
        <SettingLabel>{label}</SettingLabel>
        <RecordIcon {...shown(props)} shape={props.shape} size={32} />
      </Pressable>
      {!!props.record.look.description && (
        <View style={{ paddingHorizontal: inset ? spacing.lg : 0, paddingBottom: spacing.md }}>
          <SettingDetail>{props.record.look.description}</SettingDetail>
        </View>
      )}
      {open && <LookSheet {...props} onClose={() => setOpen(false)} />}
    </>
  );
}

/** Icon, color and description in one sheet, with the result at the top as it will appear. */
export function LookSheet({ onClose, ...props }: Props & { onClose: () => void }) {
  const t = useTheme();
  const { record, name, describe, colorless } = props;
  const [draft, setDraft] = useState<Look>(record.look);
  const [search, setSearch] = useState("");
  const change = (patch: Partial<Look>) => setDraft((now) => ({ ...now, ...patch }));
  const preview = shown({ ...props, record: { ...record, look: draft } });
  const tint = listTint(preview.color, t.dark, t.ink);
  // Without a choice, a record that has a color of its own keeps it.
  const own = props.standard?.color;
  const colors = [{ value: null, label: own ? "Standard color" : "No color" }, ...lookColors];
  const suggested = suggestAppearanceIcon(name);
  const found = searchAppearanceIcons(search);
  // The suggested icon leads, so the likely choice never needs a search.
  const choices =
    suggested && !search.trim()
      ? [suggested, ...found.filter((icon) => icon !== suggested)]
      : found;
  const changes = Object.fromEntries(
    (["icon", "color", "description"] as const)
      .map((key) => [key, key === "description" ? draft[key]?.trim() || null : draft[key]] as const)
      .filter(([key, value]) => value !== record.look[key]),
  ) as Partial<Look>;
  const done = async () => {
    if (!Object.keys(changes).length || (await record.change(changes))) onClose();
  };
  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      {/* The icons run to the sheet's own bottom edge, under the home indicator. */}
      <SafeAreaView edges={["top", "left", "right"]} style={{ flex: 1, backgroundColor: t.canvas }}>
        <SheetHeader
          title={colorless ? "Icon" : "Icon and color"}
          label="Cancel"
          disabled={record.pending}
          onClose={onClose}
        />
        <FormBody>
          <View
            accessible
            accessibilityLabel={`Preview, ${name || "no name yet"}`}
            style={{ alignItems: "center", gap: spacing.md, paddingBottom: spacing.xl }}
          >
            <RecordIcon {...preview} shape={props.shape} size={80} />
            {!!name.trim() && (
              <Text
                numberOfLines={2}
                style={{ color: t.ink, fontSize: 20, fontWeight: "600", textAlign: "center" }}
              >
                {name}
              </Text>
            )}
          </View>
          {describe && (
            <Section>
              <Field
                compact={false}
                label="Description"
                placeholder={describe}
                value={draft.description ?? ""}
                onChangeText={(description) => change({ description })}
                multiline
                maxLength={500}
              />
            </Section>
          )}
          {!colorless && (
            <Section title="Color">
              <View style={swatches}>
                {colors.map(({ value, label }) => {
                  const selected = (draft.color ?? null) === value;
                  return (
                    <Pressable
                      key={label}
                      accessibilityRole="radio"
                      accessibilityLabel={label}
                      accessibilityState={{ checked: selected }}
                      onPress={() => change({ color: value })}
                      style={{
                        width: touchTarget,
                        height: touchTarget,
                        borderRadius: touchTarget / 2,
                        alignItems: "center",
                        justifyContent: "center",
                        backgroundColor: value ?? own ?? t.canvas,
                      }}
                    >
                      {selected && (
                        <Icon name="save" size={20} color={value || own ? "#ffffff" : t.ink} />
                      )}
                    </Pressable>
                  );
                })}
              </View>
            </Section>
          )}
          <SearchField
            accessibilityLabel="Search icons"
            placeholder="Search icons"
            value={search}
            onChangeText={setSearch}
          />
          {choices.length ? (
            <Section>
              <View style={swatches}>
                {choices.map((icon) => (
                  <IconChoice
                    key={icon}
                    icon={icon}
                    tint={tint}
                    selected={lookIcons[icon] === preview.icon}
                    onPress={() => change({ icon })}
                  />
                ))}
              </View>
            </Section>
          ) : (
            <Text style={{ color: t.secondary, fontSize: 16, padding: spacing.lg }}>
              No icon matches “{search.trim()}”.
            </Text>
          )}
          <View style={{ height: 80 }} />
        </FormBody>
        <DoneFade />
        <FormSaveSpace />
        <FormSave label="Done" disabled={record.pending} onPress={() => void done()} />
      </SafeAreaView>
    </Modal>
  );
}
const swatches = {
  flexDirection: "row",
  flexWrap: "wrap",
  gap: spacing.sm,
  padding: spacing.lg,
} as const;

function IconChoice({
  icon,
  tint,
  selected,
  onPress,
}: {
  icon: AppearanceIcon;
  tint: string;
  selected: boolean;
  onPress: () => void;
}) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={`${icon[0].toUpperCase()}${icon.slice(1)}`}
      accessibilityHint={appearanceIcons[icon].slice(0, 2).join(", ")}
      accessibilityState={{ checked: selected }}
      onPress={onPress}
      style={{
        width: 48,
        height: 48,
        borderRadius: 14,
        borderCurve: "continuous",
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: selected ? t.canvas : "transparent",
      }}
    >
      <Icon
        name={lookIcons[icon]}
        size={26}
        filled={selected}
        color={selected ? tint : t.secondary}
      />
    </Pressable>
  );
}
