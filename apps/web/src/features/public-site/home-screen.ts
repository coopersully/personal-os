// Workspace icons for a person's Home Screen. Each `/open/<page>/` page wears that workspace's icon
// and opens the nohmi iPhone app there, so adding the page puts the workspace beside other apps.
// The guide that lists them is content/public/home-screen.html.

/** `id` is the workspace's path, on the web and in the app. */
const workspaces = [
  { id: "today", label: "Today" },
  { id: "mail", label: "Mail" },
  { id: "tasks", label: "Tasks" },
  { id: "calendar", label: "Calendar" },
  { id: "finances", label: "Finances" },
  { id: "notes", label: "Notes" },
] as const;

/**
 * One page per icon, because iOS takes the icon from the page being added. Solid is the default and
 * keeps the plain address, `/open/mail/`. Sun is `/open/mail-sun/` and opens the same workspace.
 */
export const homeScreenPages = [
  ...workspaces.map((workspace) => ({ ...workspace, page: workspace.id as string })),
  ...workspaces.map((workspace) => ({ ...workspace, page: `${workspace.id}-sun` })),
];

export const homeScreenPaths = homeScreenPages.map(({ page }) => `open/${page}`);

/** Icons and manifests are committed; `pnpm app-icons` in apps/mobile draws the icons. */
export const homeScreenAsset = (file: string) => `/brand/home-screen/${file}`;

/**
 * `?add`, the guide's address, shows the steps and drops the query, so the page that gets added
 * is the plain one. The plain page opens the app, again on every return to it, because a tap on
 * the icon brings back a page iOS kept. Anywhere but an iPhone or iPad it is the website.
 */
export const homeScreenScript = (id: string) => `(() => {
  if (new URLSearchParams(location.search).has("add")) {
    document.documentElement.dataset.add = "";
    history.replaceState(null, "", location.pathname);
    return;
  }
  const touchMac = navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1;
  if (!touchMac && !/iPhone|iPad|iPod/.test(navigator.userAgent)) {
    location.replace("/${id}");
    return;
  }
  const open = () => {
    location.href = "personal-os://${id}";
  };
  // Leaving before the page has loaded would stop it, and there would be nothing to come back to.
  window.addEventListener("pageshow", open, { once: true });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") open();
  });
})();`;

const styles = `:root{color-scheme:light dark;--page:#f4f4f5;--ink:#202024;--soft:#66666e;--button:#202024;--on-button:#fff}
@media (prefers-color-scheme:dark){:root{--page:#18181b;--ink:#fafafa;--soft:#a1a1aa;--button:#fafafa;--on-button:#18181b}}
body{margin:0;min-height:100svh;box-sizing:border-box;padding:48px 24px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:20px;background:var(--page);color:var(--ink);font:17px/1.45 -apple-system,system-ui,sans-serif}
img{width:112px;height:112px;border-radius:25px}
h1{margin:0;font-size:28px;line-height:1.2;text-align:center}
ol{margin:0;padding-left:24px;max-width:320px}
li{margin:10px 0}
a{color:var(--soft)}
.open{padding:14px 28px;border-radius:999px;background:var(--button);color:var(--on-button);font-weight:600;text-decoration:none}
.steps,[data-add] .launch{display:none}
[data-add] .steps{display:contents}
.launch{display:contents}`;

/** One workspace's page: complete on its own, so it opens at once on a phone. */
export function homeScreenPage({ id, label, page }: (typeof homeScreenPages)[number]): string {
  const icon = homeScreenAsset(`${page}.png`);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex">
<title>${label}</title>
<meta name="apple-mobile-web-app-title" content="${label}">
<link rel="icon" href="${icon}" type="image/png">
<link rel="apple-touch-icon" href="${icon}">
<link rel="manifest" href="${homeScreenAsset(`${page}.webmanifest`)}">
<style>${styles}</style>
<script>${homeScreenScript(id)}</script>
</head>
<body>
<img src="${icon}" alt="">
<main class="steps">
<h1>Add ${label} to your Home Screen</h1>
<ol>
<li>Tap Share in Safari. If you don’t see it, tap the menu button beside the address first.</li>
<li>Tap Add to Home Screen. It may be under View More.</li>
<li>Leave Open as Web App on, then tap Add.</li>
</ol>
<a href="/home-screen/">All workspace icons</a>
</main>
<main class="launch">
<h1>${label}</h1>
<a class="open" href="personal-os://${id}">Open ${label} in nohmi</a>
<a href="/${id}">Use the website instead</a>
</main>
</body>
</html>
`;
}
