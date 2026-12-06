import { expect, test } from "@playwright/test";

const pages = [
  ["about", "a personal harness."],
  ["docs", "your tools. your terms."],
  ["privacy", "Privacy policy"],
  ["terms", "Terms of use"],
  ["data-use", "Your data and agent access"],
  ["sms", "nohmi SMS terms and enrollment"],
  ["support", "Support and contact"],
] as const;

test.describe("public documentation without JavaScript or a session", () => {
  test.use({ javaScriptEnabled: false });

  test("the product landing page is readable and navigable", async ({ page }) => {
    const response = await page.goto("/");
    expect(response?.status()).toBe(200);
    await expect(page.locator("#workspaces .campaign-preview").getByRole("link")).toHaveCount(4);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "a little less to keep in your head.",
    );
    await expect(
      page.getByRole("link", { name: "use invite code", exact: true }).first(),
    ).toHaveAttribute("href", "/signup");
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    const footerLink = page.locator(".public-footer-link").first();
    await footerLink.hover();
    const insets = await footerLink.evaluate((link) => {
      const { paddingInlineStart, paddingInlineEnd } = getComputedStyle(link);
      return [parseFloat(paddingInlineStart), parseFloat(paddingInlineEnd)];
    });
    expect(insets[0]).toBeGreaterThan(0);
    expect(insets[0]).toBe(insets[1]);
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
      if (["about", "docs", "support"].includes(path)) {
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

  for (const workspace of ["mail", "tasks", "calendar", "finances"]) {
    test(`${workspace} guide keeps product examples next to instructions`, async ({ page }) => {
      const response = await page.goto(`/docs/${workspace}/`);
      expect(response?.status()).toBe(200);
      await expect(
        page
          .getByRole("navigation", { name: "document navigation" })
          .getByRole("link", { name: workspace, exact: true }),
      ).toHaveAttribute("aria-current", "page");
      await expect(
        page.locator(".public-guide-screenshot .device-screen__capture"),
      ).toHaveAttribute("src", `/brand/devices/${workspace}-premiere.jpg`);
      await expect(page.locator(".public-guide-example")).toHaveCount(2);
      await expect(
        page.getByText("example workflow · you, directly", { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByText("example workflow · with an agent", { exact: true }),
      ).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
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
  await links.getByRole("button", { name: "Legal", exact: true }).click();
  await page.getByRole("menuitem", { name: "SMS Policy", exact: true }).click();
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
  await expect(page.locator("#workspaces .campaign-preview")).toHaveCount(4);
  await expect(page.getByRole("heading", { name: "Mail", level: 3, exact: true })).toBeVisible();
  const mark = await page.locator(".public-nav > a img").boundingBox();
  const headline = await page.locator("#product-heading").boundingBox();
  expect(mark?.x).toBe(headline?.x);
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
  await page.getByRole("button", { name: "Already have an account? Sign in" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole("button", { name: "Log in", exact: true })).toBeVisible();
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
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  await expect(page).toHaveURL(/\/settings\?page=security$/);
  for (const destination of ["/", "/login", "/signup"]) {
    await page.goto(destination);
    await expect(page).toHaveURL(/\/today$/);
  }
  await page.goto("/privacy/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Privacy policy");
});

for (const path of ["/", "/docs/mail/"]) {
  test(`public navigation docks on scroll and clears at the top on ${path}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto(path);
    const nav = page.locator(".public-nav");
    await expect(nav.getByRole("link", { name: "sign in", exact: true })).toBeVisible();
    await expect(nav.getByRole("link", { name: "use invite code", exact: true })).toHaveCount(0);
    await expect(nav).toHaveCSS("border-radius", "9999px");
    await expect(nav).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    const edges = () =>
      nav.evaluate((node) => [
        node.querySelector("img")?.getBoundingClientRect().left,
        node.querySelector('a[href="/login"]')?.getBoundingClientRect().right,
      ]);
    const topEdges = await edges();
    await page.evaluate(() => window.scrollTo(0, 350));
    await expect
      .poll(() => nav.evaluate((node) => getComputedStyle(node).backdropFilter))
      .toBe("blur(24px) saturate(1.4)");
    const [logo, signIn] = await edges();
    expect(logo! - topEdges[0]!).toBeCloseTo(6);
    expect(topEdges[1]! - signIn!).toBeCloseTo(6);
    const bounds = await nav.boundingBox();
    expect(logo! - bounds!.x).toBeCloseTo(bounds!.x + bounds!.width - signIn!);
    expect((await page.locator(".public-header").boundingBox())?.y).toBe(0);
    await page.screenshot({ path: test.info().outputPath("scrolled-nav.png") });
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(nav).toHaveCSS("border-radius", "9999px");
    await expect(nav).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  });
}

test("public button highlights retain readable labels in dark system appearance", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "Hover is a pointer interaction.");
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/");
  for (const control of [
    page.getByRole("link", { name: "see the workspaces" }),
    page
      .getByRole("navigation", { name: "product navigation" })
      .getByRole("link", { name: "guide" }),
    page.getByRole("button", { name: "Tomorrow", exact: true }),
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
                [0.2126, 0.7152, 0.0722][index]! *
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
  await page.getByTitle("Premiere night task workspace").scrollIntoViewIfNeeded();
  await phone.getByRole("button", { name: "Open task: Send the guest list" }).click();
  await phone.getByRole("textbox", { name: "Title", exact: true }).fill("Confirm the guest list");
  await phone.getByRole("button", { name: "Save changes" }).click();
  await phone.getByRole("checkbox", { name: "Complete Confirm the guest list" }).click();
  await expect(
    phone.getByRole("checkbox", { name: "Reopen Confirm the guest list" }),
  ).toBeChecked();
  await phone.getByRole("button", { name: "Add task" }).click();
  await phone.getByRole("textbox", { name: "Title", exact: true }).fill("Test the microphones");
  await phone.getByRole("button", { name: "Save changes" }).click();
  await expect(
    phone.getByRole("button", { name: "Open task: Test the microphones" }),
  ).toBeVisible();
});

test("product headings stay stable as the workspace examples change", async ({ page }) => {
  await page.goto("/");
  for (const [id, title, mail, event, entry, reply] of [
    [
      "ride",
      "Saturday ride",
      "Jo · A first group ride",
      "Bakery shift",
      "Helmets",
      "Count you both in?",
    ],
    [
      "books",
      "Book swap",
      "Lou · I can bring the van",
      "Take Mum to her appointment",
      "Neighbors’ donations",
      "Send Lou the pickup details?",
    ],
  ]) {
    await page.getByRole("button", { name: "next example" }).click();
    await expect(page.locator("#workspaces-heading")).toHaveText("Your workspaces");
    await expect(page.locator("#agent-heading")).toHaveText("Review agent suggestions");
    const phone = page.getByTitle(title + " task workspace");
    await expect(phone).toHaveAttribute("src", "/previews/tasks/index.html?story=" + id);
    await phone.scrollIntoViewIfNeeded();
    await expect(
      page.frameLocator(".campaign-screen iframe").getByRole("heading", { name: title }),
    ).toBeVisible();
    await expect(page.locator("#mail")).toContainText(mail);
    await expect(page.locator("#calendar")).toContainText(event);
    await expect(page.locator("#finances")).toContainText(entry);
    await expect(page.getByRole("heading", { name: reply })).toBeVisible();
  }
  await page.reload();
  await expect(page.getByTitle("Premiere night task workspace")).toBeVisible();
  await expect(page.getByRole("button", { name: "next example" })).toBeVisible();
});

test("the native task editor keeps its draft when the workspace palette changes", async ({
  page,
}) => {
  await page.goto("/");
  const palette = page.getByRole("combobox", { name: "Workspace preview theme" });
  const phone = page.frameLocator("#tasks iframe");
  await phone.getByRole("button", { name: "Open task: Send the guest list" }).click();
  const title = phone.getByRole("textbox", { name: "Title", exact: true });
  await title.fill("Confirm the guest list");
  for (const [theme, canvas, ink] of [
    ["mid", "rgb(63, 63, 63)", "rgb(242, 242, 243)"],
    ["dark", "rgb(32, 33, 31)", "rgb(240, 239, 233)"],
    ["light", "rgb(246, 245, 241)", "rgb(34, 35, 33)"],
  ] as const) {
    await palette.selectOption(theme);
    await expect(phone.locator("body")).toHaveCSS("background-color", canvas);
    await expect(phone.getByRole("heading", { name: "task details", exact: true })).toHaveCSS(
      "color",
      ink,
    );
    await expect(title).toHaveValue("Confirm the guest list");
  }
  await phone.getByRole("button", { name: "Save changes" }).click();
  await expect(
    phone.getByRole("button", { name: "Open task: Confirm the guest list" }),
  ).toBeVisible();
});

test("a workspace conversation continues from its opening bubble", async ({ page, isMobile }) => {
  await page.goto("/");
  const cell = page.locator("#tasks .campaign-agent");
  const opening = cell.getByText("Deliver the final cut before the projection check.");
  const dots = cell.locator(".campaign-typing");
  await expect(dots).toHaveCSS("animation-play-state", "paused");
  await expect(opening).toBeVisible();
  const control = cell.getByRole("button", { name: "Conversation with Alder" });
  if (isMobile) {
    await control.tap();
  } else {
    await control.hover();
    await expect(dots).toHaveCSS("animation-play-state", "running");
    await page.mouse.move(0, 0);
    await expect(dots).toHaveCSS("animation-play-state", "paused");
    await expect(dots.locator("i").first()).toHaveCSS("animation-name", "none");
    await expect(dots.locator("i").first()).toHaveCSS("transform", "none");
    await control.hover();
  }
  await expect(cell.getByText("What comes next?")).toBeVisible();
  await expect(cell.getByText("The projection check, Thursday at six.")).toBeVisible();
  await expect(opening).toBeVisible();
  await page.mouse.move(0, 0);
  await control.click();
  await expect(cell.locator('[data-slot="message-bubble"]')).toHaveCount(3);
  await expect(dots).toHaveCount(0);
});

test("reply fields and the theme picker use their local palette in dark system appearance", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/");
  const picker = page.getByRole("combobox", { name: "Workspace preview theme" });
  await picker.focus();
  await expect(picker).toHaveCSS("background-color", "rgb(240, 240, 240)");
  await expect(picker).toHaveCSS("color", "rgb(32, 32, 32)");
  await page.getByRole("button", { name: "Edit entire reply" }).click();
  const reply = page.getByRole("textbox", { name: "Your reply" });
  await expect(reply).toBeFocused();
  await expect(reply).toHaveCSS("background-color", "rgb(240, 240, 240)");
  await page.getByRole("button", { name: "Write my own" }).click();
  await expect(reply).toBeFocused();
  await expect(reply).toHaveValue("");
  await expect(reply).toHaveCSS("color", "rgb(32, 32, 32)");
  await expect(page.locator(".campaign-invite")).toContainText("private beta");
  const mail = page.locator("#mail");
  await mail.getByRole("button", { name: "Draft reply" }).click();
  const draft = mail.getByRole("textbox", { name: "Reply draft" });
  for (const [theme, bg, ink] of [
    ["light", "rgb(234, 233, 227)", "rgb(34, 35, 33)"],
    ["mid", "rgb(74, 74, 75)", "rgb(242, 242, 243)"],
    ["dark", "rgb(53, 55, 49)", "rgb(240, 239, 233)"],
  ]) {
    await picker.selectOption(theme!);
    await draft.focus();
    await expect(draft).toHaveCSS("background-color", bg!);
    await expect(draft).toHaveCSS("color", ink!);
  }
});
