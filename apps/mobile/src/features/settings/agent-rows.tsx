import { View } from "react-native";
import { formBlock } from "../../components/forms/form-rows";
import { SettingDetail, SettingLabel } from "../../components/settings-row-content";

/**
 * A label above a value that needs the full row width, such as a list of evidence. It is the
 * shared stacked block, so it lines up with the rows around it.
 */
export function DetailBlock({
  label,
  lines,
  selectable = false,
}: {
  label: string;
  lines: string[];
  selectable?: boolean;
}) {
  return (
    <View testID="detail-block" style={formBlock}>
      <SettingDetail>{label}</SettingDetail>
      {keyed(lines).map(({ key, line }) => (
        <SettingLabel key={key} selectable={selectable} style={{ flex: 0 }}>
          {line}
        </SettingLabel>
      ))}
    </View>
  );
}

/** Identical lines are legitimate content, so each key counts the earlier copies of its line. */
function keyed(lines: string[]) {
  const seen = new Map<string, number>();
  return lines.map((line) => {
    const copy = seen.get(line) ?? 0;
    seen.set(line, copy + 1);
    return { key: `${line}#${copy}`, line };
  });
}

/** A record's name and what it is about, as the first block of its group. */
export function RecordSummary({ title, summary }: { title: string; summary: string }) {
  return (
    <View style={formBlock}>
      <SettingLabel style={{ flex: 0, fontWeight: "600" }}>{title}</SettingLabel>
      <SettingDetail>{summary}</SettingDetail>
    </View>
  );
}
