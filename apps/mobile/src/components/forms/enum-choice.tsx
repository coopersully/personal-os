import { Image } from "react-native";
import { Dropdown } from "../dropdown";
import { answering } from "../feedback-store";
import { EnumChoiceLabel, type EnumChoiceProps } from "./enum-choice-label";
import { PairChoice } from "./pair-choice";

export type { EnumChoiceProps } from "./enum-choice-label";

/** A row that names one value and opens the shared menu to change it. */
export function EnumChoice(props: EnumChoiceProps) {
  return props.pair ? <PairChoice {...props} /> : <MenuChoice {...props} />;
}

function MenuChoice(props: EnumChoiceProps) {
  const { label, value, options, onChange, disabled } = props;
  const selected =
    props.valueLabel ?? options.find((option) => option.value === value)?.label ?? "None";
  return (
    <Dropdown
      label={`${props.accessibilityLabel ?? label}, ${selected}`}
      menuLabel={label}
      disabled={!!disabled}
      end={!props.stacked}
      groups={[
        {
          id: "options",
          items: options.map((option) => ({
            id: option.value,
            label: option.label,
            detail: option.detail,
            icon: option.icon,
            tile: option.tile,
            leading: option.image && (
              <Image
                accessible={false}
                source={option.image}
                style={{ width: 24, height: 24, borderRadius: 12 }}
              />
            ),
            choice: "radio",
            selected: option.value === value,
            disabled,
            onPress: () => {
              if (option.value !== value) answering(onChange)(option.value);
            },
          })),
        },
      ]}
    >
      <EnumChoiceLabel {...props} />
    </Dropdown>
  );
}
