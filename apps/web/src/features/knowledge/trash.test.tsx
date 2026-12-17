// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import type { KnowledgeRecord, KnowledgeSource } from "@personal-os/domain";
import { render, screen } from "@testing-library/react";
import { memoryLinks, TrashState } from "./trash";

vi.mock("@/api", () => ({ api: {} }));

const id = "11111111-1111-4111-8111-111111111111";
const a = "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA";
const b = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const c = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const owner = "99999999-9999-4999-8999-999999999999";

const record = {
  id,
  content: {
    kind: "preference",
    value: { subject: "owner", key: "tone", value: { type: "string", value: "brief" } },
  },
  relatedRecordIds: [],
  sources: [],
  trashedAt: null,
  trashGroupId: null,
} as unknown as KnowledgeRecord;

function source(overrides: Partial<KnowledgeSource>): KnowledgeSource {
  return {
    id: owner,
    classification: "domain_record",
    actorType: "user",
    actorId: owner,
    evidence: { type: "domain_record", domain: "knowledge", id: c, revision: 1 },
    ...overrides,
  } as KnowledgeSource;
}

describe("memoryLinks", () => {
  it("collects related records and readable knowledge sources once, case-insensitively", () => {
    expect(
      memoryLinks({
        ...record,
        relatedRecordIds: [a, a.toLowerCase(), id.toUpperCase()],
        sources: [
          source({}),
          source({ availability: "unavailable" }),
          source({
            evidence: { type: "domain_record", domain: "goals", id: b, revision: 1 },
          } as Partial<KnowledgeSource>),
          source({
            evidence: { type: "observation", reference: "calendar" },
          } as Partial<KnowledgeSource>),
        ],
      }),
    ).toEqual([a.toLowerCase(), c]);
  });

  it("includes both ends of a relationship and the record an entity meaning explains", () => {
    expect(
      memoryLinks({
        ...record,
        content: {
          kind: "relationship",
          value: { subjectId: id, objectId: b, relationship: "partner", direction: "directed" },
        },
      } as KnowledgeRecord),
    ).toEqual([b]);
    expect(
      memoryLinks({
        ...record,
        content: {
          kind: "entity_meaning",
          value: { recordId: c, meaning: "Home", purpose: "planning" },
        },
      } as KnowledgeRecord),
    ).toEqual([c]);
  });
});

describe("TrashState", () => {
  it("shows nothing for a memory outside Trash", () => {
    const { container } = render(<TrashState record={record} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("explains that a trashed descendant restores with its root", () => {
    render(
      <TrashState record={{ ...record, trashedAt: new Date().toISOString(), trashGroupId: a }} />,
    );
    expect(screen.getByText("Restores with the memory it was trashed with.")).toBeInTheDocument();
  });

  it("counts the remaining days for a trashed root, singular on the last day", () => {
    const lastDay = new Date(Date.now() - 29.5 * 24 * 60 * 60 * 1000).toISOString();
    const { unmount } = render(
      <TrashState record={{ ...record, trashedAt: lastDay, trashGroupId: id }} />,
    );
    expect(screen.getByText(/Deleted for good in 1 day$/)).toBeInTheDocument();
    unmount();
    render(
      <TrashState record={{ ...record, trashedAt: new Date().toISOString(), trashGroupId: id }} />,
    );
    expect(screen.getByText(/Deleted for good in 30 days$/)).toBeInTheDocument();
  });
});
