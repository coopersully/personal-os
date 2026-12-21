import { useLocalSearchParams } from "expo-router";
import { useContext } from "react";
import { useMail } from "../../../features/mail/data";
import { InboxControls } from "../../../features/mail/inbox-controls";
import { inboxScope, scopeTarget } from "../../../features/mail/logic";
import { MailboxesScreen } from "../../../features/mail/mailboxes";
import { usePrivateMailSearch } from "../../../features/mail/private-search";
import { MailThreadList } from "../../../features/mail/thread-list";
export default function Page() {
  const controls = useContext(InboxControls);
  const { mailSearch = "" } = useLocalSearchParams<{ mailSearch?: string }>();
  const scope = controls?.scope ?? inboxScope;
  const { owner, epoch } = useMail();
  const search = usePrivateMailSearch(owner, epoch).read(mailSearch);
  return (
    <MailThreadList
      key={scopeTarget(scope)}
      scope={scope}
      localDrafts={
        scope.kind === "drafts" && search !== undefined && controls?.accountIds?.length !== 0 ? (
          <MailboxesScreen inlineDrafts accountIds={controls?.accountIds ?? []} search={search} />
        ) : undefined
      }
    />
  );
}
