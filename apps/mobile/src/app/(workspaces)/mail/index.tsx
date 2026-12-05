import { useLocalSearchParams } from "expo-router";
import { useContext } from "react";
import { InboxControls } from "../../../features/mail/inbox-controls";
import { inboxScope, scopeTarget } from "../../../features/mail/logic";
import { MailboxesScreen } from "../../../features/mail/mailboxes";
import { MailThreadList } from "../../../features/mail/thread-list";
export default function Page() {
  const controls = useContext(InboxControls);
  const { mailSearch = "" } = useLocalSearchParams<{ mailSearch?: string }>();
  const scope = controls?.scope ?? inboxScope;
  return (
    <MailThreadList
      key={scopeTarget(scope)}
      scope={scope}
      localDrafts={
        scope.kind === "drafts" && controls?.accountIds?.length !== 0 ? (
          <MailboxesScreen
            inlineDrafts
            accountIds={controls?.accountIds ?? []}
            search={mailSearch}
          />
        ) : undefined
      }
    />
  );
}
