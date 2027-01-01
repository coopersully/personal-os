// The docs front page and the former guide's address both run this. A link to a chapter of the one
// long guide (`/docs/guide/#mail`, or `/docs/#mail-what-you-can-do`) goes to the page that
// replaced it. The build fills in the chapters.
(() => {
  const chapters = __CHAPTERS__;
  const guide = location.pathname.startsWith("/docs/guide");
  function forward() {
    let id;
    try {
      id = decodeURIComponent(location.hash.slice(1));
    } catch {
      id = "";
    }
    const chapter =
      !document.getElementById(id) &&
      Object.keys(chapters).find((name) => id === name || id.startsWith(`${name}-`));
    if (chapter) {
      const section = id.slice(chapter.length + 1);
      location.replace(
        `/docs/${chapters[chapter]}/${section ? `#${encodeURIComponent(section)}` : ""}`,
      );
    } else if (guide) location.replace("/docs/");
  }
  forward();
  addEventListener("hashchange", forward);
})();
