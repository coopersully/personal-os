import type { TaskWorkspaceQuery } from "@personal-os/domain";
import { Dropdown } from "../../components/dropdown";
import { Icon } from "../../components/icons";
import { touchTarget, useTheme } from "../../theme";
export type OptionsMenuProps = {
  choices: {
    key: keyof TaskWorkspaceQuery;
    label: string;
    value: string;
    section: "filter" | "presentation";
    options: { value: string; label: string }[];
  }[];
  onChange: (key: keyof TaskWorkspaceQuery, value: string) => void;
  onAdvanced: () => void;
  onReset: () => void;
};
/** Order and grouping are set here; filters are edited in their own sheet. */
export function OptionsMenu({ choices, onChange, onAdvanced, onReset }: OptionsMenuProps) {
  const t = useTheme();
  return (
    <Dropdown
      label="Task view options"
      groups={[
        { id: "filters", items: [{ id: "filters", label: "Filters…", onPress: onAdvanced }] },
        ...choices
          .filter((choice) => choice.section === "presentation")
          .map((choice) => ({
            id: choice.key,
            title: choice.label,
            items: choice.options.map((option) => ({
              id: `${choice.key}:${option.value}`,
              label: option.label,
              choice: "radio" as const,
              selected: option.value === choice.value,
              onPress: () => onChange(choice.key, option.value),
            })),
          })),
        { id: "reset", items: [{ id: "reset", label: "Reset view", onPress: onReset }] },
      ]}
      style={{
        minWidth: touchTarget,
        minHeight: touchTarget,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Icon name="more" size={22} color={t.ink} />
    </Dropdown>
  );
}
