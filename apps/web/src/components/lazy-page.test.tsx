// @vitest-environment jsdom

import { fireEvent, render, screen } from "@testing-library/react";
import { Suspense } from "react";
import { toast } from "sonner";
import { afterEach, describe, expect, it, vi } from "vitest";
import { lazyPage, pageChunkErrorTitle } from "./lazy-page.js";

vi.mock("sonner", () => ({ toast: { error: vi.fn(), dismiss: vi.fn() } }));

afterEach(() => vi.clearAllMocks());

describe("lazyPage", () => {
  it("recovers a rejected page chunk and fetches it again on Try again", async () => {
    const load = vi
      .fn<() => Promise<(props: { name: string }) => React.ReactNode>>()
      .mockRejectedValueOnce(new TypeError("Failed to fetch dynamically imported module"))
      .mockResolvedValue(({ name }) => <p>{name} page</p>);
    const Page = lazyPage(load);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    render(
      <Suspense fallback={<p>loading</p>}>
        <Page name="Texting" />
      </Suspense>,
    );

    const recovery = await screen.findByRole("region", { name: "Page unavailable" });
    expect(recovery).toHaveTextContent(pageChunkErrorTitle);
    expect(toast.error).toHaveBeenCalledWith(pageChunkErrorTitle, {
      id: "page-chunk-unavailable",
      description: "Check your connection, then try again.",
    });

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(toast.dismiss).toHaveBeenCalledWith("page-chunk-unavailable");
    expect(await screen.findByText("Texting page")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Page unavailable" })).not.toBeInTheDocument();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("loads the chunk once while it keeps rendering", async () => {
    const load = vi.fn(async () => () => <p>tasks page</p>);
    const Page = lazyPage(load);
    const { rerender } = render(
      <Suspense fallback={null}>
        <Page />
      </Suspense>,
    );
    expect(await screen.findByText("tasks page")).toBeInTheDocument();
    rerender(
      <Suspense fallback={null}>
        <Page />
      </Suspense>,
    );
    expect(load).toHaveBeenCalledTimes(1);
  });
});
