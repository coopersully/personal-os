import { readFileSync } from "node:fs";
import {
  homeScreenAsset,
  homeScreenPage,
  homeScreenPages,
  homeScreenScript,
} from "./home-screen.js";

const publicFile = (path: string) => new URL(`../../../public${path}`, import.meta.url);
const iPhone = { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)" };

/** Runs a page's own script against a stand-in browser and reports where it went. */
function visit(search: string, navigator: object) {
  const listeners: (() => void)[] = [];
  const loaded: (() => void)[] = [];
  const browser = {
    location: { search, pathname: "/open/mail/", href: "", replace: vi.fn() },
    history: { replaceState: vi.fn() },
    document: {
      documentElement: { dataset: {} as Record<string, string> },
      visibilityState: "visible",
      addEventListener: (_name: string, listener: () => void) => listeners.push(listener),
    },
  };
  const window = {
    addEventListener: (_name: string, listener: () => void) => loaded.push(listener),
  };
  new Function("window", "navigator", "location", "history", "document", homeScreenScript("mail"))(
    window,
    navigator,
    browser.location,
    browser.history,
    browser.document,
  );
  for (const listener of loaded) listener();
  const returnToPage = () => {
    for (const listener of listeners) listener();
  };
  return { ...browser, returnToPage };
}

describe("Home Screen workspace pages", () => {
  it("opens the app on an iPhone, and again each time the icon brings the page back", () => {
    const page = visit("", iPhone);
    expect(page.location.href).toBe("personal-os://mail");
    page.location.href = "";
    page.document.visibilityState = "hidden";
    page.returnToPage();
    expect(page.location.href).toBe("");
    page.document.visibilityState = "visible";
    page.returnToPage();
    expect(page.location.href).toBe("personal-os://mail");
    expect(page.location.replace).not.toHaveBeenCalled();
  });

  it("treats an iPad that calls itself a Mac as an iPad", () => {
    const iPad = { userAgent: "Macintosh", platform: "MacIntel", maxTouchPoints: 5 };
    expect(visit("", iPad).location.href).toBe("personal-os://mail");
  });

  it("goes to the website anywhere else", () => {
    const page = visit("", { userAgent: "Macintosh", platform: "MacIntel", maxTouchPoints: 0 });
    expect(page.location.replace).toHaveBeenCalledWith("/mail");
    expect(page.location.href).toBe("");
  });

  it("shows the steps for ?add and leaves the plain address to be added", () => {
    const page = visit("?add", iPhone);
    expect(page.document.documentElement.dataset).toHaveProperty("add");
    expect(page.history.replaceState).toHaveBeenCalledWith(null, "", "/open/mail/");
    page.returnToPage();
    expect(page.location.href).toBe("");
  });

  it.each(homeScreenPages)("gives /open/$page/ its own icon, name and manifest", (entry) => {
    const { id, label, page } = entry;
    const html = homeScreenPage(entry);
    expect(html).toContain(`href="personal-os://${id}"`);
    expect(html).toContain(
      `<link rel="apple-touch-icon" href="${homeScreenAsset(`${page}.png`)}">`,
    );
    expect(html).toContain(`<meta name="apple-mobile-web-app-title" content="${label}">`);
    expect(html).toContain('<meta name="robots" content="noindex">');
    const manifest = JSON.parse(
      readFileSync(publicFile(homeScreenAsset(`${page}.webmanifest`)), "utf8"),
    );
    expect(manifest).toMatchObject({
      name: label,
      start_url: `/open/${page}/`,
      scope: `/open/${page}/`,
    });
    const icon = readFileSync(publicFile(manifest.icons[0].src));
    expect(icon.subarray(1, 4).toString()).toBe("PNG");
    expect([icon.readUInt32BE(16), icon.readUInt32BE(20)]).toEqual([512, 512]);
    const guide = readFileSync(
      new URL("../../../content/public/home-screen.html", import.meta.url),
      "utf8",
    );
    expect(guide).toContain(`href="/open/${page}/?add"`);
  });
});
