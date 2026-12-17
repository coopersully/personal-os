import { createRequire } from "node:module";
import { resolve } from "node:path";
import { expect, it } from "vitest";

const fromWorkspace = (directory: string) => createRequire(resolve(directory, "package.json"));

it.each([".", "apps/web", "apps/mobile"])(
  "loads the client and renders hooks with the same React in %s",
  (directory) => {
    // Resolve as the consumer does. A root-only import misses a split pnpm peer graph.
    const load = fromWorkspace(directory);
    const react: typeof import("react") = load("react");
    const client: typeof import("react-dom/client") = load("react-dom/client");
    const server: typeof import("react-dom/server") = load("react-dom/server");

    expect(client.createRoot).toBeTypeOf("function");
    function Probe() {
      const [value] = react.useState("ready");
      return react.createElement("span", null, value);
    }
    expect(server.renderToStaticMarkup(react.createElement(Probe))).toBe("<span>ready</span>");
  },
);

it("shares React and the client renderer between web and Testing Library", () => {
  const root = fromWorkspace(".");
  const testing = createRequire(root.resolve("@testing-library/react"));
  const web = fromWorkspace("apps/web");
  for (const name of ["react", "react-dom", "react-dom/client"]) {
    expect(root(name)).toBe(web(name));
    expect(testing(name)).toBe(web(name));
  }
});
