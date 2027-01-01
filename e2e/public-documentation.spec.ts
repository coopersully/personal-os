import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { docsPages } from "../apps/web/src/features/public-site/docs-pages.js";
import { submitSignIn } from "./session.js";

const { published }: { published: string[] } = JSON.parse(
  readFileSync(new URL("../apps/web/content/public/research.json", import.meta.url), "utf8"),
);
const essayPath = (slug: string) => `/docs/research/${slug}/`;

const pages = [
  ["about", "a personal harness."],
  ["manifesto", "manifesto"],
  ["docs", "The nohmi docs."],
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
    const response = await page.goto("/welcome/");
    expect(response?.status()).toBe(200);
    await expect(
      page.getByRole("navigation", { name: "Workspace guides" }).getByRole("link"),
    ).toHaveCount(5);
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
      if (["about", "manifesto", "docs", "support", "home-screen"].includes(path)) {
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

  test("the docs hub leads to every page, and the pages lead on to each other", async ({
    page,
  }) => {
    const response = await page.goto("/docs/");
    expect(response?.status()).toBe(200);
    // Search needs the page's script, so its button stays out of the way without it.
    await expect(page.locator("main [data-docs-search]")).toBeHidden();
    await expect(page.getByRole("heading", { name: "technical spec" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "design research" })).toBeVisible();
    await expect(
      page.locator("main").getByRole("link", { name: "read the manifesto" }),
    ).toHaveAttribute("href", "/manifesto/");
    await expect(page.locator(".public-docs-essay")).toHaveCount(published.length);
    if (!published.length) await expect(page.locator(".public-docs-empty")).toBeVisible();
    for (const { slug } of docsPages)
      await expect(page.locator(`main a[href="/docs/${slug}/"]`)).toHaveCount(1);
    await page.locator('main a[href="/docs/why/"]').click();
    for (const [index, { slug }] of docsPages.entries()) {
      await expect(page).toHaveURL(new RegExp(`/docs/${slug}/$`));
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
        "href",
        `https://nohmi.xyz/docs/${slug}/`,
      );
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        slug,
      ).toBe(true);
      // Every picture exists, and every contents link has its heading.
      for (const source of await page
        .locator(".docs-prose img")
        .evaluateAll((images) => images.map((image) => (image as HTMLImageElement).src)))
        expect((await page.request.head(source)).status(), source).toBe(200);
      expect(
        await page
          .locator(".docs-rail a")
          .evaluateAll((links) =>
            links.every((link) =>
              document.getElementById((link as HTMLAnchorElement).hash.slice(1)),
            ),
          ),
      ).toBe(true);
      const next = page.locator('.public-research-pager a[rel="next"]');
      if (index < docsPages.length - 1) await next.click();
      else await expect(next).toHaveCount(0);
    }
  });

  test("the former guide address continues to the docs", async ({ page }) => {
    await page.goto("/docs/guide/");
    await expect(page).toHaveURL(/\/docs\/$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("The nohmi docs.");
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
  // The Expo shell links to the public site; this build answers for it so no test leaves the host.
  await page.route("https://nohmi.xyz/**", async (route) => {
    const { pathname } = new URL(route.request().url());
    await route.fulfill({ response: await page.request.get(pathname) });
  });
  await links.getByRole("link", { name: "SMS Policy", exact: true }).click();
  await expect(page).toHaveURL("https://nohmi.xyz/sms/");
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
  await page.goto("/welcome/");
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

test("the opening plays once a visit and never over a waitlist link", async ({ page }) => {
  await page.route("**/v1/**", (route) => route.abort());
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.addInitScript(() => {
    new MutationObserver((records) => {
      for (const record of records)
        for (const node of record.addedNodes)
          if (node instanceof Element && node.matches(".landing-curtain"))
            document.documentElement.dataset.sawLandingCurtain = "true";
    }).observe(document, { childList: true, subtree: true });
  });
  const root = page.locator("html");
  await page.goto("/welcome/#waitlist-confirm=token");
  await expect(page.getByRole("button", { name: "Confirm email" })).toBeVisible();
  await expect(root).not.toHaveAttribute("data-saw-landing-curtain", "true");
  await page.goto("/docs/");
  await page.goto("/welcome/");
  await expect(root).toHaveAttribute("data-saw-landing-curtain", "true");
  await expect(page.locator(".landing-curtain")).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("button", { name: "Yes", exact: true })).toBeEnabled();
  await expect(root).not.toHaveAttribute("data-saw-landing-curtain", "true");
});

test("sign-up is directly addressable and browser history restores the auth page", async ({
  page,
}) => {
  await page.goto("/signup");
  await expect(page.getByLabel("Invitation code", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue", exact: true })).toBeVisible();
  await page
    .getByRole("button", {
      name: "Already have an account? Sign in",
    })
    .click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/signup$/);
  await expect(page.getByLabel("Invitation code", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Invitation code", { exact: true })).toBeVisible();
});

test("login restores a protected destination and the app opens at its own root", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/login$/);
  await page.goto("/settings?page=security");
  await expect(page).toHaveURL(/\/login\?next=/);
  await submitSignIn(page, { email: "demo+full@nohmi.test", password: "#%YxqD2Kz%8S#3" });
  await expect(page).toHaveURL(/\/settings\?page=security$/);
  for (const destination of ["/", "/login", "/signup"]) {
    await page.goto(destination);
    await expect(page).toHaveURL(/\/today$/);
  }
  await page.goto("/privacy/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Privacy policy");
});

for (const path of ["/welcome/", "/docs/"]) {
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

test("links into the former guide reach the page that replaced the chapter", async ({ page }) => {
  for (const [from, to] of [
    ["/docs/#finances", "/docs/finances/"],
    ["/docs/guide/#help", "/docs/help/"],
    ["/docs/guide/#data", "/docs/your-data/"],
    ["/docs/guide/#mail-what-you-can-do", "/docs/mail/#what-you-can-do"],
    ["/docs/guide/#devices-siri", "/docs/widgets/#ask-siri"],
    ["/docs/guide/", "/docs/"],
    ["/docs/#research", "/docs/#research"],
  ] as const) {
    await page.goto(from);
    await expect(page).toHaveURL(to);
  }
  await page.goto("/docs/#%");
  await page.evaluate(() => {
    location.hash = "mail";
  });
  await expect(page).toHaveURL("/docs/mail/");
});

test("docs search finds a section from any page and opens it from the keyboard", async ({
  page,
}) => {
  await page.goto("/docs/today/");
  await expect(page.locator(".docs-side [data-docs-search]")).toBeVisible();
  await page.keyboard.press("/");
  const input = page.getByRole("combobox", { name: "Search the docs" });
  await expect(input).toBeFocused();
  const options = page.getByRole("option");
  await input.fill("refund");
  await expect(options.first()).toContainText("Finances");
  await input.fill("notes");
  await expect(options.first()).toContainText("Notes");
  await expect(options.filter({ hasText: "Notifications" })).toHaveCount(0);
  await input.fill("self-hosting");
  await expect(options.first()).toContainText("Run it yourself");
  await input.fill("waitlist");
  await expect(options.filter({ hasText: "Install nohmi" }).first()).toBeVisible();
  await input.fill("how do I delete my account");
  await expect(options.first()).toContainText("Your data");
  await input.fill("zzzz");
  await expect(page.getByRole("status").filter({ hasText: "Nothing matches" })).toBeVisible();
  await input.fill("claude code");
  await expect(options.first()).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowDown");
  await expect(options.nth(1)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/docs\/agents\/#claude-code$/);
  await page.keyboard.press("ControlOrMeta+k");
  await expect(input).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(input).toBeHidden();
});

test("public button highlights retain readable labels in dark system appearance", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "Hover is a pointer interaction.");
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/welcome/");
  for (const control of [
    page
      .getByRole("navigation", { name: "product navigation" })
      .getByRole("link", { name: "docs" }),
    page.getByRole("button", { name: "Yes", exact: true }),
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
