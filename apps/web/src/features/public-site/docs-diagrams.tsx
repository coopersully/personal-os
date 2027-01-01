import type { ReactNode } from "react";

// The drawings in the docs. They are text in boxes rather than pictures, so they can be read
// aloud, searched, copied and zoomed, and they fold to one column on a phone.

const workspaces = [
  { id: "mail", label: "Mail" },
  { id: "tasks", label: "Tasks" },
  { id: "calendar", label: "Calendar" },
  { id: "finances", label: "Finances" },
  { id: "notes", label: "Notes" },
] as const;

function Chips({ items }: { items: readonly string[] }) {
  return (
    <ul className="docs-chips">
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );
}

function WorkspaceChips() {
  return (
    <ul className="docs-chips">
      {workspaces.map(({ id, label }) => (
        <li key={id} data-workspace={id}>
          {label}
        </li>
      ))}
    </ul>
  );
}

function Box({
  title,
  note,
  ink = false,
  children,
}: {
  title: string;
  note?: string;
  ink?: boolean;
  children?: ReactNode;
}) {
  return (
    <div className={`docs-box${ink ? " docs-box--ink" : ""}`}>
      <p className="docs-box__title">{title}</p>
      {note && <p className="docs-box__note">{note}</p>}
      {children}
    </div>
  );
}

function Flow({ steps }: { steps: readonly { title: string; note: string }[] }) {
  return (
    <ol className="docs-flow">
      {steps.map(({ title, note }) => (
        <li key={title}>
          <p className="docs-box__title">{title}</p>
          <p className="docs-box__note">{note}</p>
        </li>
      ))}
    </ol>
  );
}

function Fit() {
  return (
    <div className="docs-fit">
      <Box title="Your accounts" note="They keep the originals">
        <Chips items={["Gmail", "Google Calendar", "iCloud", "Other email", "Your bank"]} />
      </Box>
      <Box title="nohmi" note="One set of records, and the rules for changing them" ink>
        <WorkspaceChips />
        <Chips items={["Today", "Memory"]} />
      </Box>
      <div className="docs-fit__pair">
        <Box title="You" note="On iPhone, Mac and the web" />
        <Box title="Your AI, if you want it" note="Only what you allow">
          <Chips items={["Claude", "ChatGPT", "Codex", "Others"]} />
        </Box>
      </div>
    </div>
  );
}

function Layers() {
  return (
    <div className="docs-layers">
      <div className="docs-layers__row">
        <Box title="The app" note="iPhone, Mac and web, from one codebase" />
        <Box title="MCP server" note="Offers the same API to agents as tools" />
      </div>
      <Box
        title="API"
        note="Who is asking, what they may do, whether the input is valid, and what changed"
        ink
      />
      <Box title="Workspaces" note="Each owns its records and rules">
        <WorkspaceChips />
      </Box>
      <div className="docs-layers__row">
        <Box title="PostgreSQL" note="Every record, with its owner and history" />
        <Box title="Connectors" note="Gmail, Google Calendar, iCloud, IMAP, Plaid" />
      </div>
    </div>
  );
}

const owned = [
  { ...workspaces[0], there: ["Conversations", "Messages"], here: ["Drafts", "Filing rules"] },
  { ...workspaces[1], there: [], here: ["Tasks", "Projects", "Habits", "Goals"] },
  { ...workspaces[2], there: ["Events"], here: ["Time blocks"] },
  {
    ...workspaces[3],
    there: ["Accounts", "Transactions"],
    here: ["Categories", "Bills", "Budget"],
  },
  { ...workspaces[4], there: [], here: ["Pages", "Collections"] },
];

function Ownership() {
  return (
    <div className="docs-owned">
      {owned.map(({ id, label, there, here }) => (
        <div key={id} className="docs-owned__column" data-workspace={id}>
          <p className="docs-box__title">{label}</p>
          <p className="docs-box__note">Starts in nohmi</p>
          <Chips items={here} />
          {there.length > 0 && (
            <>
              <p className="docs-box__note">Original elsewhere</p>
              <Chips items={there} />
            </>
          )}
        </div>
      ))}
    </div>
  );
}

const exampleAccess = ["Change", "Change", "Read", "Off", "Read"] as const;

function Access() {
  return (
    <ul className="docs-access" aria-label="An example: one app, a level for each workspace">
      {workspaces.map(({ id, label }, index) => (
        <li key={id} data-workspace={id}>
          <span>{label}</span>
          <span className="docs-access__levels">
            {["Off", "Read", "Change"].map((level) => (
              <span key={level} data-on={level === exampleAccess[index] || undefined}>
                {level}
                {level === exampleAccess[index] && <span className="sr-only">, chosen</span>}
              </span>
            ))}
          </span>
        </li>
      ))}
    </ul>
  );
}

function Decision() {
  return (
    <div className="docs-decision">
      <div className="docs-decision__card">
        <p className="docs-box__note">Finances · 1 of 3</p>
        <p className="docs-decision__question">Is Figma a subscription?</p>
        <p className="docs-box__note">$15.00 on the 4th, three months in a row</p>
        <p className="docs-decision__answers">
          <span>No</span>
          <span>Yes</span>
        </p>
      </div>
    </div>
  );
}

function Host() {
  return (
    <div className="docs-layers">
      <Box title="Your browser, or an agent on this computer" note="http://127.0.0.1, one port" />
      <Box title="One address" note="Open to this computer only" ink>
        <Chips items={["App /", "API /v1", "Agents /mcp"]} />
      </Box>
      <Box title="PostgreSQL" note="Only the API can reach it" />
    </div>
  );
}

const diagrams = {
  fit: {
    caption: "Your accounts on one side, you and your AI on the other, and one set of records.",
    Drawing: Fit,
  },
  layers: {
    caption: "Everything above the API goes through it. Nothing above it keeps records.",
    Drawing: Layers,
  },
  change: {
    caption: "A change, from a tap to your provider.",
    Drawing: () => (
      <Flow
        steps={[
          { title: "Send", note: "From the app or an agent" },
          { title: "Check", note: "Who, what they may do, valid input" },
          { title: "Apply", note: "The workspace’s own rules" },
          { title: "Save", note: "The record and its history" },
          { title: "Tell the provider", note: "Queued, then confirmed" },
        ]}
      />
    ),
  },
  ownership: {
    caption: "Where each kind of record starts, and where its original is.",
    Drawing: Ownership,
  },
  access: {
    caption:
      "An example. This app can change mail and tasks, read calendar and notes, and never sees money.",
    Drawing: Access,
  },
  decision: {
    caption: "The record, the reason, and two answers.",
    Drawing: Decision,
  },
  mcp: {
    caption: "The same order for every change.",
    Drawing: () => (
      <Flow
        steps={[
          { title: "Look", note: "search_tasks, get_task" },
          { title: "Preview", note: "When there is a preview tool" },
          { title: "Change", note: "update_task" },
          { title: "Check", note: "Read what came back" },
        ]}
      />
    ),
  },
  host: {
    caption: "What pnpm env:start runs on your computer.",
    Drawing: Host,
  },
} as const;

export function DocsDiagram({ name }: { name: string }) {
  if (!(name in diagrams)) throw new Error(`Unknown docs drawing: ${name}.`);
  const { caption, Drawing } = diagrams[name as keyof typeof diagrams];
  return (
    <figure className="docs-figure">
      <Drawing />
      <figcaption>{caption}</figcaption>
    </figure>
  );
}
