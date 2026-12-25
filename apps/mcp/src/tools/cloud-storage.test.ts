import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import type { PersonalOsApiClient } from "@personal-os/api-client";
import type { AccessScope } from "@personal-os/domain";
import { createPersonalOsMcpServer } from "../server.js";

const accountId = "11111111-1111-4111-8111-111111111111";
const id = "22222222-2222-4222-8222-222222222222";

async function connect(api: Record<string, unknown>, scopes: AccessScope[]) {
  const server = createPersonalOsMcpServer({
    api: api as unknown as PersonalOsApiClient,
    scopes: new Set(scopes),
    readOnly: false,
    timeZone: "UTC",
  });
  const client = new Client({ name: "storage-test", version: "1" });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  onTestFinished(async () => {
    vi.unstubAllGlobals();
    await client.close();
    await server.close();
  });
  return async (name: string, args: Record<string, unknown> = {}) => {
    const output = await client.callTool({ name, arguments: args });
    return JSON.stringify(output.content).replaceAll("\\", "");
  };
}
const both: AccessScope[] = ["storage:read", "storage:write"];

it("reads accounts, names and one file", async () => {
  const api = {
    getCloudStorage: vi.fn(async () => ({ accounts: [{ provider: "dropbox" }] })),
    searchCloudFiles: vi.fn(async () => ({ files: [{ name: "w2.pdf" }] })),
    openCloudFile: vi.fn(async () => ({ text: "hello" })),
  };
  const call = await connect(api, ["storage:read"]);
  expect(await call("get_cloud_storage")).toContain("dropbox");
  expect(await call("search_cloud_files", { q: "w2", sort: "largest" })).toContain("w2.pdf");
  expect(api.searchCloudFiles).toHaveBeenCalledWith({
    q: "w2",
    sort: "largest",
    offset: 0,
    limit: 50,
  });
  expect(await call("open_cloud_file", { accountId, id: "id:a" })).toContain("hello");
  expect(api.openCloudFile).toHaveBeenCalledWith(accountId, "id:a");
});

it("reports what came of a change, or that it still waits", async () => {
  const wait = setTimeout;
  vi.stubGlobal("setTimeout", (run: () => void, ms?: number) => wait(run, ms === 1_000 ? 0 : ms));
  const statuses = ["waiting", "done"];
  const api = {
    changeCloudFiles: vi.fn(async () => ({ id, status: "waiting" })),
    getCloudChange: vi.fn(async () => ({ id, status: statuses.shift() ?? "undoing" })),
    undoCloudChange: vi.fn(async () => ({ id, status: "undoing" })),
  };
  const call = await connect(api, both);
  const files = [{ id: "id:a", moveTo: "/Taxes/w2.pdf" }];
  expect(await call("organize_cloud_files", { accountId, reason: "Taxes", files })).toContain(
    '"status": "done"',
  );
  expect(api.getCloudChange).toHaveBeenCalledTimes(2);
  // It gives up after a few looks and says it is still under way.
  expect(await call("undo_cloud_change", { id })).toContain('"status": "undoing"');
  expect(api.getCloudChange).toHaveBeenCalledTimes(7);

  api.changeCloudFiles.mockResolvedValueOnce({ id, status: "asked" });
  expect(
    await call("organize_cloud_files", {
      accountId,
      reason: "Old",
      files: [{ id: "id:a", trash: true }],
    }),
  ).toContain('"status": "asked"');
  expect(api.getCloudChange).toHaveBeenCalledTimes(7);
});
