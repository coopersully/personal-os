import { personFactsFromRecords } from "./finance-maintenance-service.js";

describe("resumed Finance person-fact checkpoints", () => {
  it("does not resurrect preflight gaps after a completed projection cleared them", () => {
    const preflight = {
      step: "preflight",
      status: "completed",
      result: { personFacts: { missing: ["commitments"] } },
    };
    const records = (projectionResult: unknown) =>
      [
        preflight,
        { step: "budget_and_health_projection", status: "completed", result: projectionResult },
      ] as unknown as Parameters<typeof personFactsFromRecords>[0];
    expect(personFactsFromRecords(records({}))).toBeNull();
    expect(personFactsFromRecords(records({ personFacts: { missing: [] } }))).toEqual({
      missing: [],
    });
    expect(
      personFactsFromRecords([preflight] as unknown as Parameters<
        typeof personFactsFromRecords
      >[0]),
    ).toEqual({ missing: ["commitments"] });
  });
});
