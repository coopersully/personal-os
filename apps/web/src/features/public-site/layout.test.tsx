// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { GuideVisuals } from "./guide-visuals.js";
import { PublicSiteLayout } from "./layout.js";

describe("PublicSiteLayout", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("docks the header from scroll position when scroll timelines are unsupported", () => {
    vi.stubGlobal("CSS", { supports: () => false });
    const { container } = render(<PublicSiteLayout>Body</PublicSiteLayout>);
    const header = container.querySelector("header") as HTMLElement;
    expect(header.dataset.docked).toBe("false");
    window.scrollY = 64;
    fireEvent.scroll(window);
    expect(header.dataset.docked).toBe("true");
    window.scrollY = 0;
  });

  it("leaves docking to CSS when scroll timelines are supported", () => {
    vi.stubGlobal("CSS", { supports: () => true });
    const { container } = render(<PublicSiteLayout contentId="main">Body</PublicSiteLayout>);
    expect((container.querySelector("header") as HTMLElement).dataset.docked).toBeUndefined();
    expect(screen.getByRole("link", { name: /skip/i })).toHaveAttribute("href", "#main");
  });
});

describe("GuideVisuals", () => {
  it("renders nothing for a workspace without guide examples", () => {
    const { container } = render(<GuideVisuals workspace="unknown" kind="manual" />);
    expect(container).toBeEmptyDOMElement();
  });
});
