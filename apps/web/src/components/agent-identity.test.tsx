// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { agentAccountFixture } from "../test-fixtures/agent-account";
import { AgentIdentity } from "./agent-identity";

it("keeps the bundled portrait through a rename or platform change", () => {
  const loaded = vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(true);
  const width = vi.spyOn(HTMLImageElement.prototype, "naturalWidth", "get").mockReturnValue(384);
  try {
    const view = render(<AgentIdentity account={agentAccountFixture} />);
    const avatar = view.container.querySelector("img");
    expect(avatar).toHaveAttribute(
      "src",
      expect.stringMatching(/^\/brand\/agents\/portrait-\w+\.png$/),
    );
    const src = avatar?.getAttribute("src");
    view.rerender(
      <AgentIdentity
        account={{
          ...agentAccountFixture,
          displayName: "Maple",
          platform: "claude",
          accountLabel: null,
        }}
      />,
    );
    expect(screen.getByText("Maple")).toBeVisible();
    expect(screen.getByText("Claude")).toBeVisible();
    expect(view.container.querySelector("img")).toHaveAttribute("src", src);
  } finally {
    loaded.mockRestore();
    width.mockRestore();
  }
});
