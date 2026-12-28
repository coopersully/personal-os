import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import type { PersonalOsApiClient } from "@personal-os/api-client";
import type { AccessScope } from "@personal-os/domain";
import { createPersonalOsMcpServer } from "../server.js";

const saved = {
  dependents: null,
  effectiveDate: "2026-03-01",
  employer: "Example Studio",
  employmentType: "full_time",
  expectedNetPay: 2400,
  grossAnnualIncome: 82000,
  householdSize: 2,
  housingStatus: "renting",
  monthlyHousingCost: 1400,
  nextPayday: "2026-12-31",
  payAccountId: "11111111-1111-4111-8111-111111111111",
  payFrequency: "semimonthly",
  reserveTargetMonths: 6,
  role: "Designer",
  updatedAt: "2026-12-01T12:00:00.000Z",
};

async function update(profile: object | null, args: Record<string, unknown>) {
  const updateFinanceProfile = vi.fn(async (input: Record<string, unknown>) => input);
  const server = createPersonalOsMcpServer({
    api: {
      getFinanceProfile: vi.fn(async () => profile),
      updateFinanceProfile,
    } as unknown as PersonalOsApiClient,
    scopes: new Set<AccessScope>(["finances:read", "finances:write"]),
    timeZone: "UTC",
  });
  const client = new Client({ name: "finance-profile-update-test", version: "1" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  try {
    const response = await client.callTool({ name: "update_finance_profile", arguments: args });
    expect(response.isError, JSON.stringify(response.content)).not.toBe(true);
    return updateFinanceProfile.mock.calls[0]?.[0];
  } finally {
    await client.close();
    await server.close();
  }
}

describe("update_finance_profile", () => {
  it("keeps the saved pay and household details an update does not mention", async () => {
    const { effectiveDate: _from, updatedAt, ...kept } = saved;
    expect(await update(saved, { monthlyHousingCost: 1500 })).toMatchObject({
      ...kept,
      expectedUpdatedAt: updatedAt,
      monthlyHousingCost: 1500,
    });
  });

  it("clears only the field sent as null", async () => {
    expect(await update(saved, { nextPayday: null })).toMatchObject({
      employer: "Example Studio",
      expectedNetPay: 2400,
      nextPayday: null,
    });
  });

  it("names what it read for a later day, so a change already saved there is not replaced", async () => {
    expect(
      await update(saved, { effectiveDate: "9999-01-01", expectedNetPay: 2600 }),
    ).toMatchObject({
      effectiveDate: "9999-01-01",
      employer: "Example Studio",
      expectedNetPay: 2600,
      // The API takes this only while nothing is saved for that day yet.
      expectedUpdatedAt: saved.updatedAt,
      payFrequency: "semimonthly",
    });
  });

  it("adds an earlier period without naming the current profile's revision", async () => {
    const sent = await update(saved, { effectiveDate: "2026-02-01" });
    expect(sent).toMatchObject({ effectiveDate: "2026-02-01", employer: "Example Studio" });
    expect(sent).not.toHaveProperty("expectedUpdatedAt");
  });

  it("saves a first profile from the fields given, saying it saw none", async () => {
    expect(await update(null, { expectedNetPay: 2400, payFrequency: "semimonthly" })).toMatchObject(
      { employer: null, expectedNetPay: 2400, expectedUpdatedAt: null, role: null },
    );
  });
});
