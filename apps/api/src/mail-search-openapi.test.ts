import { createOpenApiDocument } from "./openapi.js";

describe("private Mail search operations", () => {
  const { paths } = createOpenApiDocument("https://api.example.test");
  const lists = ["/v1/mail/thread-summaries", "/v1/mail/threads"] as const;

  it.each([...lists, "/v1/workspaces/mail/search"] as const)(
    "publishes a protected, uncached JSON read for %s",
    (path) => {
      const operation = paths[path].post;
      expect(operation.security).toEqual(paths["/v1/mail/threads"].get.security);
      expect(operation["x-required-scopes"]).toEqual(["mail:read"]);
      expect(operation.requestBody.required).toBe(true);
      expect(operation.responses[200].headers["Cache-Control"].schema.const).toBe("no-store");
      expect(operation).not.toHaveProperty("parameters");
    },
  );

  it.each(lists)(
    "retains GET and documents the paired page cursor and wire flags on %s",
    (path) => {
      expect(paths[path].get).toBeDefined();
      const operation = paths[path].post;
      expect(operation.responses[200].description).toBe(paths[path].get.responses[200].description);
      expect(operation.requestBody.content["application/json"].schema).toMatchObject({
        properties: {
          accountIds: { type: "string", description: expect.stringContaining("Comma-separated") },
          unread: { enum: ["true", "false"] },
          query: { minLength: 1, maxLength: 200 },
          limit: { oneOf: [{ minimum: 1, maximum: 200 }, { type: "string" }] },
          beforeId: { format: "uuid" },
          beforeReceivedAt: {
            anyOf: [{ format: "date-time" }, { type: "string", pattern: expect.any(String) }],
          },
        },
        dependentRequired: { beforeId: ["beforeReceivedAt"], beforeReceivedAt: ["beforeId"] },
      });
    },
  );

  it("preserves generic workspace GET and limits the private POST to Mail", () => {
    expect(Object.keys(paths["/v1/workspaces/{workspace}/search"])).toEqual(["get"]);
    const operation = paths["/v1/workspaces/mail/search"].post;
    expect(operation.requestBody.content["application/json"].schema).toMatchObject({
      required: ["q"],
      properties: {
        q: { minLength: 1, maxLength: 200 },
        kind: { enum: ["all", "content", "reviews"] },
        includeArchived: { enum: ["true", "false"] },
        offset: { minimum: 0, maximum: 10000 },
        limit: { minimum: 1, maximum: 50 },
      },
    });
  });
});
