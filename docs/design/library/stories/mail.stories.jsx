import React, { useState } from "react";
import { useLocation } from "react-router-dom";
import { MessageAttachments } from "@/components/message-attachments";
import { SidebarMenu } from "@/components/ui/sidebar";
import { FloatingMailComposer } from "@/features/mail/floating-compose";
import { MailLayoutControl } from "@/features/mail/layout-control";
import {
  MailDraftList,
  mailListScopeFromSearch,
  Reader,
  ThreadRow,
  UnifiedMailDestinations,
} from "@/features/mail/mail";
import { MailProfilePreferenceFields } from "@/features/mail/profile-preference-fields";
import { MailStewardshipReview } from "@/features/mail/stewardship-page";
import f from "./mail-fixtures.json";
export default { title: "Workspaces/Mail" };
function Threads({ unread = false }) {
  const [active, setActive] = useState(null);
  return (
    <div className="mail-workspace--list">
      <div className="mail-thread-list">
        {[
          f.thread,
          {
            ...f.thread,
            id: "reply",
            subject: "Paper order",
            snippet: "The paper arrives on Friday.",
          },
        ].map((t) => (
          <ThreadRow
            key={t.id}
            thread={{ ...t, unread: unread && active !== t.id }}
            active={active === t.id}
            density="comfortable"
            select={() => setActive(t.id)}
          />
        ))}
      </div>
    </div>
  );
}
export const Thread = { render: Threads };
export const UnreadThread = { render: Threads, args: { unread: true } };
export const Conversation = {
  render: ({ single = false }) => (
    <div className="mail-workspace--reader">
      <div className="mail-reader">
        <Reader
          messages={single ? [f.messages.at(-1)] : f.messages}
          thread={f.thread}
          timeZone="UTC"
        />
      </div>
    </div>
  ),
};
export const SingleMessage = { ...Conversation, args: { single: true } };
export const Compose = {
  render: () => <FloatingMailComposer accounts={[f.account]} intent={{ draft: f.draft }} />,
};
function DraftsDemo({ empty = false }) {
  const [drafts, setDrafts] = useState(empty ? [] : [f.draft]);
  const [intent, setIntent] = useState(null);
  return (
    <>
      <MailDraftList
        drafts={drafts}
        openDraft={setIntent}
        reconcile={() => setDrafts([])}
        remove={() => setDrafts([])}
      />
      {intent && <FloatingMailComposer accounts={[f.account]} intent={intent} />}
    </>
  );
}
export const Drafts = { render: DraftsDemo };
export const EmptyDrafts = { render: DraftsDemo, args: { empty: true } };
function Mailboxes() {
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  return (
    <SidebarMenu>
      <UnifiedMailDestinations
        listScope={mailListScopeFromSearch(params)}
        selectedAccountIds={[]}
        onNavigate={() => {}}
      />
    </SidebarMenu>
  );
}
export const Scopes = { render: Mailboxes };
export const Layout = { render: () => <MailLayoutControl /> };
function Preferences() {
  const [preferences, set] = useState({});
  return <MailProfilePreferenceFields preferences={preferences} onChange={set} disabled={false} />;
}
export const PreferencesForm = { render: Preferences };

export const Attachments = {
  render: () => (
    <MessageAttachments
      attachments={[
        { id: "supplies", filename: "supplies.txt", contentType: "text/plain", size: 18 },
      ]}
      load={async () => ({
        filename: "supplies.txt",
        contentType: "text/plain",
        data: btoa("Paper, pens, chalk"),
        size: 18,
      })}
    />
  ),
};

export const Stewardship = {
  render: () => (
    <MailStewardshipReview
      pending={false}
      review={{
        state: "maintained_with_questions",
        evidenceCutoff: "2026-10-22T14:00:00Z",
        nextMaintenanceAt: "2026-10-23T14:00:00Z",
        playbookVersion: "1.0.0",
        rulebookVersion: "1",
        sourceFreshness: "current",
        openQuestionCount: 1,
        scope: { type: "all_outstanding" },
      }}
    />
  ),
};
