// The docs front page and the former guide's address both run this. A link to a chapter of the one
// long guide (`/docs/guide/#mail`, or `/docs/#mail-what-you-can-do`) goes to the page that
// replaced it, or to the page a section moved to. The build fills in both.
(() => {
  const chapters = __CHAPTERS__;
  const sections = __SECTIONS__;
  const guide = location.pathname.startsWith("/docs/guide");
  function forward() {
    let id;
    try {
      id = decodeURIComponent(location.hash.slice(1));
    } catch {
      id = "";
    }
    const here = document.getElementById(id);
    if (!here && Object.hasOwn(sections, id)) {
      location.replace(`/docs/${sections[id]}`);
      return;
    }
    const chapter =
      !here && Object.keys(chapters).find((name) => id === name || id.startsWith(`${name}-`));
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
