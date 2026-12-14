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

export function ruleAccountLabels(rule: MailRule, setup?: MailSetupContext) {
  return rule.sourceIds.map((id) => {
    const account = setup?.accounts.find((candidate) => candidate.accountId === id);
    return account?.email ?? account?.label ?? "Unavailable account";
  });
}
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
  const fields = {
    sender: "Sender",
    subject: "Subject",
    snippet: "Message preview",
    any: "Sender, subject or preview",
  };
  return (
    <View style={{ gap: 8 }}>
      {(
        [
          {
            label: "If",
            icon: "search",
            text: `${fields[rule.condition.field]} ${rule.condition.operator.replaceAll("_", " ")} “${rule.condition.value}”`,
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
        {rule.sourceIds.length
          ? "Applies to " + ruleAccountLabels(rule, setup).join(", ")
          : "No accounts selected"}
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
