import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchPinterestBoardPins } from "./pinterest.js";

const board = "https://www.pinterest.com/example/board/";
const image = '"https://i.pinimg.com/236x/first.jpg"';

afterEach(() => vi.useRealTimers());

describe("Pinterest public board connector", () => {
  it("normalizes regional board hosts and extracts only bounded Pinterest images", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(
        boardResponse(
          [
            image,
            image,
            '"https://i.pinimg.com/originals/second.webp"',
            '"https://evil.test/private.png"',
          ].join(" "),
        ),
      );
    const pins = await fetchPinterestBoardPins(
      "https://uk.pinterest.com/example/board/?source=x#saved",
      fetch,
    );
    expect(fetch).toHaveBeenCalledWith(
      board,
      expect.objectContaining({ redirect: "manual", signal: expect.any(AbortSignal) }),
    );
    expect(pins.map((p) => p.imageUrl)).toEqual([
      "https://i.pinimg.com/736x/first.jpg",
      "https://i.pinimg.com/originals/second.webp",
    ]);
    const bounded = await fetchPinterestBoardPins(
      board,
      vi
        .fn()
        .mockResolvedValue(
          boardResponse(
            `"https://i.pinimg.com/236x/${"a".repeat(2100)}.jpg" ` +
              Array.from({ length: 110 }, (_, i) => `"https://i.pinimg.com/236x/${i}.png"`).join(
                " ",
              ),
          ),
        ),
    );
    expect(bounded).toHaveLength(100);
  });

  it("rejects discovery images and feeds belonging to another board", async () => {
    await expect(
      fetchPinterestBoardPins(board, vi.fn().mockResolvedValue(new Response(image))),
    ).rejects.toMatchObject({ code: "not_found" });
    const response = boardResponse(image);
    const page = (await response.text()).replaceAll("/example/board/", "/example/different/");
    await expect(
      fetchPinterestBoardPins(board, vi.fn().mockResolvedValue(new Response(page))),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("rejects untrusted URLs without making a network request", async () => {
    const fetch = vi.fn();
    for (const url of [
      "http://pinterest.com/a/b/",
      "https://pinterest.com:444/a/b/",
      "https://user:pass@pinterest.com/a/b/",
      "https://pinterest.com.evil.test/a/b/",
      "https://pinterest.com/a/",
    ]) {
      await expect(fetchPinterestBoardPins(url, fetch)).rejects.toMatchObject({
        code: "invalid_request",
      });
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it("rejects redirects, provider failures, network failures and empty bodies", async () => {
    for (const response of [
      boardResponse(null, { status: 302, headers: { location: "http://127.0.0.1/private" } }),
      boardResponse("Unavailable", { status: 503 }),
    ]) {
      await expect(
        fetchPinterestBoardPins(board, vi.fn().mockResolvedValue(response)),
      ).rejects.toMatchObject({ code: "service_unavailable" });
    }
    await expect(
      fetchPinterestBoardPins(board, vi.fn().mockRejectedValue(new Error("network"))),
    ).rejects.toMatchObject({ code: "service_unavailable" });
    for (const response of [boardResponse(null), boardResponse("No image data")]) {
      await expect(
        fetchPinterestBoardPins(board, vi.fn().mockResolvedValue(response)),
      ).rejects.toMatchObject({ code: "not_found" });
    }
  });

  it("enforces advertised and streamed 4 MiB limits", async () => {
    await expect(
      fetchPinterestBoardPins(
        board,
        vi
          .fn()
          .mockResolvedValue(boardResponse(image, { headers: { "content-length": "9999999" } })),
      ),
    ).rejects.toThrow("4 MiB");
    const cancel = vi.fn();
    let sent = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(new Uint8Array(++sent === 1 ? 4 * 1024 * 1024 : 1));
      },
      cancel,
    });
    await expect(
      fetchPinterestBoardPins(board, vi.fn().mockResolvedValue(boardResponse(stream))),
    ).rejects.toThrow("4 MiB");
    expect(cancel).toHaveBeenCalled();
    const exact = boardResponse(image + " ".repeat(4 * 1024 * 1024 - image.length));
    await expect(
      fetchPinterestBoardPins(board, vi.fn().mockResolvedValue(exact)),
    ).resolves.toHaveLength(1);
  });

  it("bounds both a stalled connection and a stalled response stream", async () => {
    vi.useFakeTimers();
    const fetch = vi.fn().mockImplementation(() => new Promise(() => undefined));
    const request = fetchPinterestBoardPins(board, fetch);
    const rejection = expect(request).rejects.toMatchObject({ code: "service_unavailable" });
    await vi.advanceTimersByTimeAsync(10_000);
    await rejection;
    expect(fetch.mock.calls[0]?.[1].signal.aborted).toBe(true);
    const cancel = vi.fn();
    const stream = new ReadableStream<Uint8Array>({ cancel });
    const stalled = fetchPinterestBoardPins(
      board,
      vi.fn().mockResolvedValue(boardResponse(stream)),
    );
    const stalledRejection = expect(stalled).rejects.toMatchObject({ code: "service_unavailable" });
    await vi.advanceTimersByTimeAsync(10_000);
    await stalledRejection;
    expect(cancel).toHaveBeenCalled();
  });
});

function boardResponse(body?: BodyInit | null, init?: ResponseInit): Response {
  if (typeof body !== "string") return new Response(body, init);
  const pins = [...body.matchAll(/https:\/\/[^"\s<>]+/g)].flatMap((match) => {
    try {
      const url = new URL(match[0]);
      if (
        url.protocol !== "https:" ||
        url.hostname !== "i.pinimg.com" ||
        url.username ||
        url.password
      )
        return [];
      return [{ type: "pin", images: { "736x": { url: url.href } } }];
    } catch {
      return [];
    }
  });
  if (!pins.length) return new Response(body, init);
  const resources = {
    BoardResource: Object.fromEntries(
      ["board", "mindset"].map((slug) => [
        slug,
        { data: { id: "test-board", url: `/example/${slug}/` } },
      ]),
    ),
    BoardFeedResource: { '[ ["board_id", "test-board"] ]': { data: pins } },
  };
  const page = `<script id="__PWS_INITIAL_PROPS__" type="application/json">${JSON.stringify({ initialReduxState: { resources } })}</script>`;
  return new Response(body.length === 4 * 1024 * 1024 ? page.padEnd(body.length, " ") : page, init);
}

it.each(["{", "{}", '{"initialReduxState":{}}'])(
  "fails closed for malformed or missing provider state: %s",
  async (state) => {
    await expect(
      fetchPinterestBoardPins(
        board,
        vi
          .fn()
          .mockResolvedValue(new Response(`<script id="__PWS_INITIAL_PROPS__">${state}</script>`)),
      ),
    ).rejects.toMatchObject({ code: "not_found" });
  },
);

it("ignores malformed board/feed entries and uses safe alternate image sizes", async () => {
  const resources = {
    BoardResource: {
      empty: {},
      null: { data: null },
      scalar: { data: 1 },
      missingId: { data: { url: "/example/board/" } },
      missingUrl: { data: { id: "b" } },
      badId: { data: { id: 1, url: "/example/board/" } },
      badUrl: { data: { id: "b", url: 1 } },
      invalidUrl: { data: { id: "b", url: "https://[" } },
      external: { data: { id: "b", url: "https://evil.test/example/board/" } },
      valid: { data: { id: "b", url: "/example/board/" } },
    },
    BoardFeedResource: {
      badData: { data: {} },
      malformed: { data: [] },
      "{}": { data: [] },
      '[null,["other","b"],["board_id","another"]]': { data: [] },
      '[["board_id","b"]]': {
        data: [
          null,
          { type: "ad" },
          { type: "pin" },
          { type: "pin", images: { orig: { url: "https://i.pinimg.com/originals/original.png" } } },
          { type: "pin", images: { "474x": { url: "https://i.pinimg.com/474x/medium.jpg" } } },
          { type: "pin", images: { "236x": { url: "https://i.pinimg.com/236x/small.webp" } } },
          { type: "pin", images: { orig: { url: "https://evil.test/image.png" } } },
        ],
      },
    },
  };
  const response = new Response(
    `<script id="__PWS_INITIAL_PROPS__">${JSON.stringify({ initialReduxState: { resources } })}</script>`,
  );
  const pins = await fetchPinterestBoardPins(board, vi.fn().mockResolvedValue(response));
  expect(pins.map((pin) => pin.imageUrl)).toEqual([
    "https://i.pinimg.com/originals/original.png",
    "https://i.pinimg.com/736x/medium.jpg",
    "https://i.pinimg.com/736x/small.webp",
  ]);
});

it.each([
  "https://evil.test/image.jpg",
  "broken",
  "https://i.pinimg.com/736x/" + "a".repeat(2048) + ".jpg",
  42,
])("falls back from an invalid preferred Pinterest rendition: %s", async (preferred) => {
  const resources = {
    BoardResource: { board: { data: { id: "b", url: "/example/board/" } } },
    BoardFeedResource: {
      '[["board_id","b"]]': {
        data: [
          {
            type: "pin",
            images: {
              "736x": { url: preferred },
              orig: { url: "https://i.pinimg.com/originals/valid.jpg" },
            },
          },
        ],
      },
    },
  };
  const response = new Response(
    `<script id="__PWS_INITIAL_PROPS__">${JSON.stringify({ initialReduxState: { resources } })}</script>`,
  );
  await expect(
    fetchPinterestBoardPins(board, vi.fn().mockResolvedValue(response)),
  ).resolves.toEqual([
    {
      id: "https://i.pinimg.com/originals/valid.jpg",
      imageUrl: "https://i.pinimg.com/originals/valid.jpg",
      title: null,
    },
  ]);
});
