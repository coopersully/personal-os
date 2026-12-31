import type { MailDestination } from "@personal-os/client-features/navigation";
import { useRendererNavigate } from "@personal-os/web/renderer";
import type { ReactNode } from "react";
import { useMacCompose } from "../shell/mac-window";
import { defaultMailSender } from "./account-identity";
import { BrowserComposeAction } from "./browser-compose-action.web";
import { browserMailSearchScope, mailLocationWith } from "./browser-state";
import { useMail, useMailAccounts } from "./data";
import { InboxControls, updatesView } from "./inbox-controls";
import { askInboxView } from "./inbox-visit";
import { inboxScope } from "./logic";
import { usePrivateMailSearch } from "./private-search";
import { MailThreadList } from "./thread-list";

const inbox: MailDestination = { family: "mail", scope: "all", accounts: [] };
const controls = { views: [], chosen: "all", choose: () => {} };

/** Mail's Overview in the browser and on the Mac. A conversation opens beside the inbox. */
export function BrowserMailOverview({ above, below }: { above: ReactNode; below: ReactNode }) {
  const navigate = useRendererNavigate();
  const { owner, epoch } = useMail();
  const search = usePrivateMailSearch(owner, epoch, browserMailSearchScope(inbox));
  const sender = defaultMailSender(useMailAccounts().data ?? []);
  const compose = () => navigate(mailLocationWith(inbox, { compose: "new" }));
  // The Mac File menu's New Message opens the same composer as the floating button.
  useMacCompose(sender ? compose : null);
  return (
    <InboxControls.Provider value={controls}>
      <MailThreadList
        grouped
        scope={inboxScope}
        above={above}
        below={below}
        outside={{
          open: (thread) => navigate(mailLocationWith(inbox, { thread })),
          inbox: (view, text) => {
            if (view !== "all") askInboxView(updatesView(view));
            navigate(mailLocationWith(inbox, { q: search.save(text) }));
          },
          composeAction: <BrowserComposeAction onPress={compose} />,
        }}
      />
    </InboxControls.Provider>
  );
}
