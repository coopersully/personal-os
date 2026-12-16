import { workPreview } from "./helpers.js";

describe("work preview", () => {
  it("keeps only trimmed text fields, truncates long values and caps the list at four", () => {
    const long = `  ${"a".repeat(700)}  `;
    const preview = workPreview([
      ["Subject", "  Lease renewal  "],
      ["Empty", "   "],
      ["Count", 3],
      ["Body", long],
      ["Sender", "landlord@example.com"],
      ["Note", "Due Friday"],
      ["Extra", "dropped"],
    ]);
    expect(preview.map((field) => field.label)).toEqual(["Subject", "Body", "Sender", "Note"]);
    expect(preview[0]?.value).toBe("Lease renewal");
    expect(preview[1]?.value).toHaveLength(600);
    expect(preview[1]?.value.endsWith("…")).toBe(true);
  });
});
