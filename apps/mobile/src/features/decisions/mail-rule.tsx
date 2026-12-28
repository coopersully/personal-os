import type {
  MailRule,
  MailRuleAction,
  MailRulePreview,
  MailSetupContext,
} from "@personal-os/domain";
import { Text, View } from "react-native";
import { SecondaryItem } from "../../components/dashboard-ui";
import { Icon } from "../../components/icons";
import { useTheme } from "../../theme";

function actionText(action: MailRuleAction, setup?: MailSetupContext) {
  const mailbox = setup?.accounts
    .flatMap((a) => a.mailboxes ?? [])
    .find((box) => box.id === action.mailboxId);
  const verb = {
    archive: "Archive",
    mark_read: "Mark read",
    star: "Star",
    trash: "Move to Trash",
    add_label: `Apply ${mailbox?.name ?? "label"}`,
  }[action.type];
  return action.afterDays
    ? `${verb} after ${action.afterDays} ${action.afterDays === 1 ? "day" : "days"}`
    : `${verb} immediately`;
}

const fields = {
  sender: "Sender",
  subject: "Subject",
  snippet: "Message preview",
  any: "Sender, subject or preview",
};
const conditionText = ({ condition }: MailRule) =>
  `${fields[condition.field]} ${condition.operator.replaceAll("_", " ")} “${condition.value}”`;
/** The whole rule in one sentence, for someone who can't see its picture. */
export const ruleWords = (rule: MailRule, setup?: MailSetupContext) =>
  `If ${conditionText(rule)}, then ${rule.actions.map((action) => actionText(action, setup)).join(", ")}.`;

export function RuleEvidence({
  rule,
  preview,
  setup,
}: {
  rule: MailRule;
  preview?: MailRulePreview | undefined;
  setup?: MailSetupContext | undefined;
}) {
  const t = useTheme();
  return (
    <View style={{ gap: 8 }}>
      {(
        [
          {
            label: "If",
            icon: "search",
            text: conditionText(rule),
          },
          {
            label: "Then",
            icon: "views",
            text: rule.actions.map((a) => actionText(a, setup)).join("\n"),
          },
        ] as const
      ).map((row) => (
        <SecondaryItem key={row.label}>
          <View style={{ flexDirection: "row", gap: 8, alignItems: "flex-start" }}>
            <Icon name={row.icon} color={t.secondary} size={15} />
            <Text style={{ color: t.ink, flexShrink: 1 }}>
              <Text style={{ fontWeight: "600" }}>{row.label} </Text>
              {row.text}
            </Text>
          </View>
        </SecondaryItem>
      ))}
      <Text style={{ color: t.secondary }}>
        {rule.sourceIds
          .map((id) => setup?.accounts.find((a) => a.accountId === id)?.email ?? "Mail account")
          .join(", ")}
      </Text>
      {preview && (
        <Text style={{ color: t.secondary }}>
          {preview.matchedCount} of {preview.scannedCount} recent conversations match. Applies to
          future mail.
        </Text>
      )}
    </View>
  );
}
