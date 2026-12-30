import { type GuideTopic, guidePages, guideTopics } from "@personal-os/domain";
import { type Href, router, useLocalSearchParams } from "expo-router";
import { Text, View } from "react-native";
import { RowTile, rowTone } from "../../components/forms/row-look";
import type { IconName } from "../../components/icons";
import { useWorkspaceAccess } from "../../navigation/access";
import { useTheme } from "../../theme";
import { PageRow, PageTitle, RowGroup, SectionTitle } from "../tasks/page-parts";
import { PageBar, PhonePage } from "./phone-page";

type Theme = ReturnType<typeof useTheme>;
const looks: Record<GuideTopic, { icon: IconName; color: (t: Theme) => string }> = {
  basics: { icon: "info", color: () => rowTone.gray },
  today: { icon: "today", color: () => rowTone.orange },
  mail: { icon: "mail", color: (t) => t.mail },
  tasks: { icon: "tasks", color: (t) => t.tasks },
  calendar: { icon: "calendar", color: (t) => t.calendar },
  finances: { icon: "finances", color: (t) => t.finances },
  notes: { icon: "note", color: (t) => t.notes },
  storage: { icon: "cloud", color: () => rowTone.storage },
  memory: { icon: "memory", color: () => rowTone.memory },
  rituals: { icon: "moon", color: () => rowTone.night },
  devices: { icon: "monitor", color: () => rowTone.ink },
  texting: { icon: "reply", color: () => rowTone.gray },
  upkeep: { icon: "bolt", color: () => rowTone.ink },
  access: { icon: "hand", color: () => rowTone.gray },
};
const groups: readonly (readonly GuideTopic[])[] = [
  ["basics", "today"],
  ["mail", "tasks", "calendar", "finances", "notes"],
  ["memory", "rituals"],
  ["devices", "texting", "upkeep", "access"],
];

/** How nohmi works, in the same short pages agents open. */
export function GuideScreen() {
  const { topic } = useLocalSearchParams<{ topic?: string }>();
  const open = guideTopics.find((value) => value === topic);
  return open ? <GuidePage topic={open} /> : <Contents />;
}

function Contents() {
  const t = useTheme();
  const access = useWorkspaceAccess();
  // An account with one workspace reads about that one and what every account has.
  const reads = (topic: GuideTopic) =>
    access.full || topic === "basics" || topic === "access" || access.includes(topic);
  return (
    <PhonePage>
      <PageTitle title="How nohmi works" />
      {groups
        .map((topics) => topics.filter(reads))
        .filter((topics) => topics.length > 0)
        .map((topics) => (
          <RowGroup key={topics[0]}>
            {topics.map((topic) => (
              <PageRow
                key={topic}
                leading={<RowTile icon={looks[topic].icon} color={looks[topic].color(t)} />}
                title={guidePages[topic].title}
                action
                onPress={() => router.push(`/settings/guide?topic=${topic}` as Href)}
              />
            ))}
          </RowGroup>
        ))}
    </PhonePage>
  );
}

function GuidePage({ topic }: { topic: GuideTopic }) {
  const t = useTheme();
  const { title, sections } = guidePages[topic];
  return (
    <PhonePage>
      <PageBar title="" back={{ label: "How nohmi works", href: "/settings/guide" }} />
      <PageTitle title={title} />
      {sections.map((section) => (
        <View key={section.title} style={{ gap: 8 }}>
          <SectionTitle title={section.title} />
          <RowGroup>
            {section.lines.map((line) => (
              <Text
                key={line}
                selectable
                style={{
                  color: t.ink,
                  fontSize: 16,
                  lineHeight: 23,
                  padding: 14,
                }}
              >
                {line}
              </Text>
            ))}
          </RowGroup>
        </View>
      ))}
    </PhonePage>
  );
}
