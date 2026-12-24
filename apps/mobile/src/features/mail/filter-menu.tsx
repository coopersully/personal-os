import { Image } from "expo-image";
import { Text } from "react-native";
import { Chevron } from "../../components/chevron";
import { Dropdown } from "../../components/dropdown";
import type { IconName } from "../../components/icons";
import { useTheme } from "../../theme";

type Choice = {
  id: string;
  name: string;
  icon: IconName;
  photo?: string | null | undefined;
  checked: boolean;
  toggle(): void;
};

export function MailFilterMenu({
  title,
  choices,
  accounts = false,
}: {
  title: string;
  choices: Choice[];
  accounts?: boolean;
}) {
  const theme = useTheme();
  return (
    <Dropdown
      label={`${title}, choose ${accounts ? "inboxes" : "conversation view"}`}
      menuLabel={accounts ? "Inboxes" : "Conversation view"}
      groups={[
        {
          id: "choices",
          items: choices.map((choice) => ({
            id: choice.id,
            label: choice.name,
            icon: choice.icon,
            leading: choice.photo ? (
              <Image
                source={choice.photo}
                contentFit="cover"
                style={{ width: 24, height: 24, borderRadius: 12 }}
              />
            ) : undefined,
            choice: accounts ? "checkbox" : "radio",
            selected: choice.checked,
            stays: accounts,
            onPress: choice.toggle,
          })),
        },
      ]}
      style={{ flexShrink: 1, minHeight: 44, flexDirection: "row", alignItems: "center", gap: 6 }}
    >
      <Text
        numberOfLines={1}
        maxFontSizeMultiplier={1.4}
        style={{ flexShrink: 1, color: theme.secondary, fontSize: 14, fontWeight: "600" }}
      >
        {title}
      </Text>
      <Chevron direction="down" size="text" />
    </Dropdown>
  );
}
