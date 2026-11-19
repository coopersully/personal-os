import snapshots from "./fixture-data";

type RecordData = Record<string, unknown>;
/** Only synthetic, in-memory records. This module never contacts a service. */
export function settingsFixture(path: string, init?: RequestInit): Response | undefined {
  const method = init?.method ?? "GET";
  if (method === "GET") return undefined;
  const input = typeof init?.body === "string" ? JSON.parse(init.body) : {};
  const now = new Date().toISOString();
  const store = snapshots as unknown as Record<string, RecordData>;
  const collections = [
    ["/v1/goals", "goals", "goal"],
    ["/v1/motives", "motives", "motive"],
    ["/v1/calendars", "calendars", "calendar"],
    ["/v1/mail/rules", "rules", "rule"],
    ["/v1/sessions", "sessions", "session"],
    ["/v1/invitations", "invitations", "invitation"],
  ];
  for (const [base = "", plural = "", singular = ""] of collections) {
    if (path !== base && !path.startsWith(`${base}/`)) continue;
    const list = store[base]?.[plural] as RecordData[] | undefined;
    if (!list) return undefined;
    const id = path.slice(base.length + 1).split("/")[0];
    if (!id && method === "POST") {
      const record = {
        ...list[0],
        ...input,
        id: crypto.randomUUID(),
        createdAt: now,
        updatedAt: now,
      };
      list.push(record);
      return Response.json({ [singular]: record });
    }
    const index = list.findIndex((record) => record.id === id);
    if (index < 0) return Response.json({ message: "Record not found" }, { status: 404 });
    if (method === "DELETE") {
      list.splice(index, 1);
      return new Response(null, { status: 204 });
    }
    if (method === "PATCH") {
      list[index] = { ...list[index], ...input, updatedAt: now };
      return Response.json({ [singular]: list[index] });
    }
  }
  if (path === "/v1/finances/profile" && method === "PUT") {
    const config = store["/v1/finances/configuration"];
    const income = config?.income as { value: RecordData | null; state: string };
    income.value = { ...income.value, ...input, updatedAt: now };
    income.state = "loaded";
    return Response.json({ profile: income.value });
  }
  const scope = path.match(/^\/v1\/texting\/notifications\/preferences\/(global|finances)$/)?.[1];
  if (scope && method === "PATCH") {
    const status = store["/v1/texting/notifications"];
    const preferences = status?.preferences as RecordData[];
    const index = preferences.findIndex((record) => record.scope === scope);
    const record = {
      scope,
      revision: Number(input.expectedRevision ?? 0) + 1,
      preferences: input.preferences,
    };
    if (index < 0) preferences.push(record);
    else preferences[index] = record;
    if (scope === "global" && status) status.effective = input.preferences;
    return Response.json(record);
  }
  return undefined;
}
