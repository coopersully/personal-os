import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { renderer } from "./renderer.js";

const signIn = renderer === "vite" ? "Log in" : "Sign in";

const { published }: { published: string[] } = JSON.parse(
  readFileSync(new URL("../apps/web/content/public/research.json", import.meta.url), "utf8"),
);
const essayPath = (slug: string) => `/docs/research/${slug}/`;

const pages = [
  ["about", "a personal harness."],
  ["manifesto", "manifesto"],
  ["docs", "The nohmi docs."],
  ["docs/guide", "The nohmi guide."],
  ["privacy", "Privacy policy"],
  ["terms", "Terms of use"],
  ["data-use", "Your data and agent access"],
  ["sms", "nohmi SMS terms and enrollment"],
  ["support", "Support and contact"],
  ["home-screen", "A Home Screen icon for each workspace."],
] as const;

test.describe("public documentation without JavaScript or a session", () => {
  test.use({ javaScriptEnabled: false });

  test("the product landing page is readable and navigable", async ({ page }) => {
    const response = await page.goto("/");
    expect(response?.status()).toBe(200);
    await expect(
      page.getByRole("navigation", { name: "Workspace guides" }).getByRole("link"),
    ).toHaveCount(4);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "a little less to keep in your head.",
    );
    await expect(
      page.getByRole("link", { name: "use invite code", exact: true }).first(),
    ).toHaveAttribute("href", "/signup");
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await page
      .getByRole("navigation", { name: "public documentation" })
      .getByRole("link", { name: "privacy" })
      .click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Privacy policy");
  });

  for (const [path, title] of pages) {
    test(`${path} is readable and navigable`, async ({ page }) => {
      const response = await page.goto(`/${path}/`);
      expect(response?.status()).toBe(200);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
      await expect(page.getByRole("navigation", { name: "public documentation" })).toBeVisible();
      await expect(page.locator('header [data-slot="navigation-menu"]')).toBeVisible();
      if (["about", "manifesto", "docs", "docs/guide", "support", "home-screen"].includes(path)) {
        await expect(page.locator("main.public-editorial")).toBeVisible();
      } else {
        await expect(page.locator('main [data-slot="card"]')).toBeVisible();
      }
      expect(
        await page
          .locator("footer")
          .evaluate(
            (footer) =>
              getComputedStyle(footer).backgroundColor !==
              getComputedStyle(document.body).backgroundColor,
          ),
      ).toBe(true);
      await expect(page.locator("footer")).toContainText(
        `© Cooper Sullivan ${new Date().getFullYear()}`,
      );
      await expect(page.locator('footer a[href^="mailto:"]')).toHaveCount(0);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      ).toBe(true);
      if (path === "about" || path === "sms") {
        await page.screenshot({ path: test.info().outputPath(`${path}.png`), fullPage: true });
      }
      await page.keyboard.press("Tab");
      await expect(page.getByRole("link", { name: "skip to content" })).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(page.getByRole("main")).toBeFocused();
      await page
        .getByRole("navigation", { name: "public documentation" })
        .getByRole("link", { name: "privacy" })
        .click();
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Privacy policy");
    });
  }

  test("the guide is one continuous page with every chapter and its examples", async ({ page }) => {
    const response = await page.goto("/docs/guide/");
    expect(response?.status()).toBe(200);
    const contents = page.getByRole("navigation", { name: "Guide contents" });
    await expect(contents.getByRole("link")).toHaveCount(13);
    await expect(page.locator(".guide-chapter")).toHaveCount(13);
    // Search needs the page's script, so the form stays out of the way without it.
    await expect(page.locator(".guide-search")).toBeHidden();
    for (const workspace of ["mail", "tasks", "calendar", "finances"]) {
      const chapter = page.locator(`#${workspace}`);
      await expect(
        chapter.locator(".public-guide-screenshot .device-screen__capture"),
      ).toHaveAttribute("src", `/brand/devices/${workspace}-premiere.jpg`);
      await expect(chapter.locator(".public-guide-example")).toHaveCount(2);
    }
    await contents.getByRole("link", { name: "Finances", exact: true }).click();
    await expect(page).toHaveURL(/\/docs\/guide\/#finances$/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  });

  for (const chapter of ["today", "mail", "tasks", "calendar", "finances", "agents"]) {
    test(`the former ${chapter} guide address continues to its chapter`, async ({ page }) => {
      await page.goto(`/docs/${chapter}/`);
      await expect(page).toHaveURL(new RegExp(`/docs/guide/#${chapter}$`));
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("The nohmi guide.");
    });
  }

  test("the docs hub links the guide chapters, manifesto, research and policies", async ({
    page,
  }) => {
    const response = await page.goto("/docs/");
    expect(response?.status()).toBe(200);
    const chapters = page.getByRole("list", { name: "Guide chapters" }).getByRole("link");
    await expect(chapters).toHaveCount(13);
    await expect(page.getByRole("heading", { name: "design research" })).toBeVisible();
    await expect(
      page.locator("main").getByRole("link", { name: "read the manifesto" }),
    ).toHaveAttribute("href", "/manifesto/");
    await expect(page.locator(".public-docs-essay")).toHaveCount(published.length);
    if (!published.length) await expect(page.locator(".public-docs-empty")).toBeVisible();
    await chapters.filter({ hasText: "Finances" }).click();
    await expect(page).toHaveURL(/\/docs\/guide\/#finances$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("The nohmi guide.");
  });

  for (const [index, slug] of published.entries()) {
    test(`published research essay ${slug} is readable from the hub`, async ({ page, request }) => {
      const path = essayPath(slug);
      const canonical = `https://nohmi.xyz${path}`;
      await page.goto("/docs/");
      const link = page.locator(".public-docs-essay").nth(index);
      await expect(link).toHaveAttribute("href", path);
      const title = await link.locator(".public-docs-essay__title").innerText();
      await link.click();
      await expect(page).toHaveURL(path);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
      await expect(page.locator(".public-research-prose")).toBeVisible();
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", canonical);
      await expect(page.locator('meta[property="og:url"]')).toHaveAttribute("content", canonical);
      expect(
        JSON.parse(await page.locator('script[type="application/ld+json"]').innerText()),
      ).toMatchObject({
        "@type": "Article",
        url: canonical,
      });
      expect(await (await request.get("/sitemap.xml")).text()).toContain(`<loc>${canonical}</loc>`);
      expect(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth <= window.innerWidth &&
            Array.from(document.querySelectorAll('link[rel="stylesheet"]')).some(
              (link) => (link as HTMLLinkElement).sheet !== null,
            ),
        ),
      ).toBe(true);
      const headings = await page
        .locator(".public-research-prose h2")
        .evaluateAll((nodes) => nodes.map((node) => node.id));
      expect(new Set(headings).size).toBe(headings.length);
      // The contents rail collapses on narrow screens, but its anchors must still match.
      const contents = page.locator(".public-research-contents a");
      expect(
        await contents.evaluateAll((links) => links.map((link) => link.getAttribute("href"))),
      ).toEqual(headings.length > 1 ? headings.map((id) => `#${id}`) : []);
      if (headings.length > 1 && (await page.evaluate(() => window.innerWidth >= 768))) {
        await contents.last().click();
        await expect(page.locator(".public-research-prose h2:target")).toHaveAttribute(
          "id",
          headings.at(-1) ?? "",
        );
      }
      for (const [rel, neighbor] of [
        ["prev", published[index - 1]],
        ["next", published[index + 1]],
      ] as const) {
        const pager = page.locator(`.public-research-pager a[rel="${rel}"]`);
        if (neighbor) await expect(pager).toHaveAttribute("href", essayPath(neighbor));
        else await expect(pager).toHaveCount(0);
      }
      await page.getByRole("link", { name: "all research", exact: true }).click();
      await expect(page).toHaveURL("/docs/#research");
    });
  }

  test("extensionless policy URLs also resolve to the actual documents", async ({ page }) => {
    await page.goto("/privacy");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Privacy policy");
    await page.goto("/terms");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Terms of use");
  });
});

test("sign-in exposes public policies without granting messaging consent", async ({ page }) => {
  await page.goto("/login");
  const links = page.getByRole("navigation", { name: "About nohmi and policies" });
  await expect(links).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("sign-in.png"), fullPage: true });
  if (renderer === "vite") {
    await links.getByRole("button", { name: "Legal", exact: true }).click();
    await page.getByRole("menuitem", { name: "SMS Policy", exact: true }).click();
  } else {
    // The Expo shell links to the public site; this build answers for it so no test leaves the host.
    await page.route("https://nohmi.xyz/**", async (route) => {
      const { pathname } = new URL(route.request().url());
      await route.fulfill({ response: await page.request.get(pathname) });
    });
    await links.getByRole("link", { name: "SMS Policy", exact: true }).click();
    await expect(page).toHaveURL("https://nohmi.xyz/sms/");
  }
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "nohmi SMS terms and enrollment",
  );
  await expect(page.locator("main")).toContainText("does not collect a phone number or enroll you");
  await expect(page.locator("input")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
});

test("the product landing page links to dedicated authentication and public documents", async ({
  page,
}) => {
  await page.route("**/v1/**", (route) => route.abort());
  await page.goto("/");
  await expect(
    page.getByRole("heading", { level: 1, name: "a little less to keep in your head." }),
  ).toBeVisible();
  await page.getByRole("tab", { name: "mail", exact: true }).click();
  await expect(page.getByRole("tabpanel")).toContainText("Sorted before you look.");
  await expect(
    page
      .getByRole("navigation", { name: "product navigation" })
      .getByRole("link", { name: "sign in", exact: true }),
  ).toHaveAttribute("href", "/login");
  await expect(
    page.getByRole("link", { name: "use invite code", exact: true }).first(),
  ).toHaveAttribute("href", "/signup");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await page.screenshot({ path: test.info().outputPath("landing.png"), fullPage: true });
  await page
    .getByRole("navigation", { name: "public documentation" })
    .getByRole("link", { name: "privacy" })
    .click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Privacy policy");
});

test("sign-up is directly addressable and browser history restores the auth page", async ({
  page,
}) => {
  await page.goto("/signup");
  await expect(page.getByLabel("Confirm password", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Create account", exact: true })).toBeVisible();
  await page
    .getByRole(renderer === "vite" ? "button" : "link", {
      name: "Already have an account? Sign in",
    })
    .click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole("button", { name: signIn, exact: true })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/signup$/);
  await expect(page.getByLabel("Confirm password", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Confirm password", { exact: true })).toBeVisible();
});

test("login restores a protected destination and does not replace the product root", async ({
  page,
}) => {
  await page.goto("/settings?page=security");
  await expect(page).toHaveURL(/\/login\?next=/);
  await page.getByLabel("Email", { exact: true }).fill("demo+full@nohmi.test");
  await page.getByLabel("Password", { exact: true }).fill("#%YxqD2Kz%8S#3");
  await page.getByRole("button", { name: signIn, exact: true }).click();
  await expect(page).toHaveURL(/\/settings\?page=security$/);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.addInitScript(() => {
    new MutationObserver((records) => {
      if (
        records.some((record) =>
          [...record.addedNodes].some(
            (node) => node instanceof Element && node.matches(".landing-curtain"),
          ),
        )
      )
        document.documentElement.dataset.sawLandingCurtain = "true";
    }).observe(document, { childList: true, subtree: true });
  });
  for (const destination of ["/", "/login", "/signup"]) {
    await page.goto(destination);
    await expect(page).toHaveURL(/\/today$/);
    await expect(page.locator("html")).not.toHaveAttribute("data-saw-landing-curtain", "true");
  }
  await page.goto("/privacy/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Privacy policy");
});

for (const path of ["/", "/docs/"]) {
  test(`public navigation docks on scroll and clears at the top on ${path}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto(path);
    const nav = page.locator(".public-nav");
    await expect(nav.getByRole("link", { name: "sign in", exact: true })).toBeVisible();
    await expect(nav.getByRole("link", { name: "use invite code", exact: true })).toHaveCount(0);
    await expect(nav).toHaveCSS("border-radius", "9999px");
    await expect(nav).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await page.evaluate(() => window.scrollTo(0, 350));
    await expect
      .poll(() => nav.evaluate((node) => getComputedStyle(node).backdropFilter))
      .toBe("blur(24px) saturate(1.4)");
    expect((await page.locator(".public-header").boundingBox())?.y).toBe(0);
    await page.screenshot({ path: test.info().outputPath("scrolled-nav.png") });
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(nav).toHaveCSS("border-radius", "9999px");
    await expect(nav).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  });
}

test("a guide chapter link from before the guide moved still reaches the chapter", async ({
  page,
}) => {
  await page.goto("/docs/#finances");
  await expect(page).toHaveURL(/\/docs\/guide\/#finances$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("The nohmi guide.");
  await page.goto("/docs/#help");
  await expect(page).toHaveURL(/\/docs\/guide\/#help$/);
  await page.goto("/docs/#mail-what-you-can-do");
  await expect(page).toHaveURL(/\/docs\/guide\/#mail-what-you-can-do$/);
  await page.goto("/docs/#%");
  await page.evaluate(() => {
    location.hash = "mail";
  });
  await expect(page).toHaveURL(/\/docs\/guide\/#mail$/);
  await page.goto("/docs/#research");
  await expect(page).toHaveURL(/\/docs\/#research$/);
});

test("guide search finds a section, jumps to it and clears", async ({ page }) => {
  await page.goto("/docs/guide/");
  const input = page.getByRole("searchbox", { name: "Search the guide" });
  await expect(input).toBeVisible();
  await page.keyboard.press("/");
  await expect(input).toBeFocused();
  await input.fill("refund");
  const results = page.locator("#guide-search-results");
  await expect(results.getByRole("link").first()).toContainText("Finances");
  await expect(page.getByRole("navigation", { name: "Guide contents" })).toBeHidden();
  await input.fill("zzzz");
  await expect(results).toContainText("Nothing in the guide matches that.");
  await input.fill("undo");
  await results.getByRole("link").first().click();
  await expect(page).toHaveURL(/\/docs\/guide\/#[a-z-]+$/);
  await expect(input).toHaveValue("");
  await expect(page.getByRole("navigation", { name: "Guide contents" })).toBeVisible();
});

test("public button highlights retain readable labels in dark system appearance", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "Hover is a pointer interaction.");
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/");
  for (const control of [
    page
      .getByRole("navigation", { name: "product navigation" })
      .getByRole("link", { name: "docs" }),
    page.getByRole("button", { name: "Keep it", exact: true }),
    page.getByRole("button", { name: "No", exact: true }),
  ]) {
    await control.hover();
    await expect
      .poll(() =>
        control.evaluate((node) => {
          const style = getComputedStyle(node);
          const luminance = (color: string) => {
            const channels = color.match(/[\d.]+/g)?.map(Number) ?? [];
            if (channels.length !== 3) return NaN;
            return channels.reduce((total, value, index) => {
              const s = value / 255;
              return (
                total +
                ([0.2126, 0.7152, 0.0722][index] ?? 0) *
                  (s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4)
              );
            }, 0);
          };
          const bg = luminance(style.backgroundColor);
          const fg = luminance(style.color);
          return (Math.max(bg, fg) + 0.05) / (Math.min(bg, fg) + 0.05);
        }),
      )
      .toBeGreaterThanOrEqual(4.5);
  }
});

test("the phone runs the mobile task editor with disposable records", async ({ page }) => {
  await page.goto("/");
  const phone = page.frameLocator('iframe[title="Premiere night task workspace"]');
  const frame = page.getByTitle("Premiere night task workspace");
  await frame.scrollIntoViewIfNeeded();
  await expect
    .poll(() =>
      frame.evaluate((node) => {
        const tile = node.closest("#workspaces");
        if (!tile) return false;
        const screen = node.getBoundingClientRect();
        const bounds = tile.getBoundingClientRect();
        return screen.height > 0 && screen.top >= bounds.top && screen.bottom <= bounds.bottom + 1;
      }),
    )
    .toBe(true);
  await phone.getByRole("button", { name: "Open task: Send the guest list" }).click();
  await phone.getByRole("textbox", { name: "Title", exact: true }).fill("Confirm the guest list");
  await phone.getByRole("button", { name: "Save changes" }).click();
  await phone.getByRole("checkbox", { name: "Complete Confirm the guest list" }).click();
  await expect(
    phone.getByRole("checkbox", { name: "Reopen Confirm the guest list" }),
  ).toBeChecked();
  await phone.getByRole("button", { name: "Add task" }).click();
  await phone.getByRole("textbox", { name: "Title", exact: true }).fill("Test the microphones");
  await phone.getByRole("button", { name: "Add task" }).click();
  await expect(
    phone.getByRole("button", { name: "Open task: Test the microphones" }),
  ).toBeVisible();
});
