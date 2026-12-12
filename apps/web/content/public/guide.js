// Guide search and contents highlighting. Inlined into /docs/guide/ by the public document generator.
(() => {
  const form = document.querySelector(".guide-search");
  const input = document.getElementById("guide-search-input");
  const results = document.getElementById("guide-search-results");
  const status = document.querySelector("[data-guide-search-status]");
  const contents = document.querySelector(".guide-contents");
  const chapters = [...document.querySelectorAll(".guide-chapter")];
  if (!form || !input || !results || !status || !contents) return;

  const entries = [];
  for (const chapter of chapters) {
    const label = chapter.querySelector("h2")?.textContent ?? "";
    let entry = { id: chapter.id, chapter: label, title: label, text: "" };
    entries.push(entry);
    const nodes = chapter.querySelectorAll(
      ".public-prose > *, .public-guide-example, .public-guide-screenshot figcaption",
    );
    for (const node of nodes) {
      if (node.tagName === "H3") {
        entry = { id: node.id, chapter: label, title: node.textContent ?? "", text: "" };
        entries.push(entry);
      } else if (node.closest(".public-prose")) {
        const parts = node.matches("p") ? [node] : node.querySelectorAll("li, dt, dd, p");
        for (const part of parts) entry.text += ` ${part.textContent ?? ""}`;
      } else {
        // Example cards and captions: join each piece of text so words do not run together.
        const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) entry.text += ` ${walker.currentNode.textContent ?? ""}`;
      }
    }
  }
  for (const entry of entries) {
    entry.text = entry.text.replace(/\s+/g, " ").trim();
    entry.haystack = `${entry.chapter} ${entry.title} ${entry.text}`.toLowerCase();
    entry.heading = entry.title.toLowerCase();
  }

  function snippet(text, terms) {
    const lower = text.toLowerCase();
    const hits = terms.map((term) => lower.indexOf(term)).filter((at) => at >= 0);
    const first = hits.length ? Math.min(...hits) : 0;
    const start = first > 60 ? text.lastIndexOf(" ", first - 40) + 1 : 0;
    const slice = text.slice(start, start + 150);
    const fragment = document.createDocumentFragment();
    if (start > 0) fragment.append("…");
    const pattern = new RegExp(
      `(${terms.map((term) => term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`,
      "gi",
    );
    for (const [index, piece] of slice.split(pattern).entries()) {
      if (index % 2) {
        const mark = document.createElement("mark");
        mark.textContent = piece;
        fragment.append(mark);
      } else {
        fragment.append(piece);
      }
    }
    if (start + 150 < text.length) fragment.append("…");
    return fragment;
  }

  function search() {
    const terms = input.value.toLowerCase().split(/\s+/).filter(Boolean);
    results.replaceChildren();
    if (!terms.length) {
      results.hidden = true;
      contents.hidden = false;
      status.textContent = "";
      return;
    }
    const matches = entries
      .filter((entry) => terms.every((term) => entry.haystack.includes(term)))
      .map((entry) => ({
        entry,
        score: terms.filter((term) => entry.heading.includes(term)).length,
      }))
      .sort((left, right) => right.score - left.score)
      .slice(0, 8);
    for (const { entry } of matches) {
      const item = document.createElement("li");
      const link = document.createElement("a");
      link.href = `#${entry.id}`;
      const chapter = document.createElement("span");
      chapter.textContent = entry.chapter;
      const title = document.createElement("strong");
      title.textContent = entry.title;
      const text = document.createElement("p");
      text.append(snippet(entry.text, terms));
      link.append(chapter, title, text);
      item.append(link);
      results.append(item);
    }
    if (!matches.length) {
      const empty = document.createElement("li");
      empty.className = "guide-results__empty";
      empty.textContent = "Nothing in the guide matches that.";
      results.append(empty);
    }
    results.hidden = false;
    contents.hidden = true;
    status.textContent = matches.length
      ? `${matches.length} ${matches.length === 1 ? "result" : "results"}`
      : "No results";
  }

  form.hidden = false;
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    results.querySelector("a")?.click();
  });
  input.addEventListener("input", search);
  results.addEventListener("click", (event) => {
    if (!(event.target instanceof Element) || !event.target.closest("a")) return;
    input.value = "";
    search();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && document.activeElement === input) {
      input.value = "";
      search();
      input.blur();
    } else if (
      event.key === "/" &&
      !event.metaKey &&
      !event.ctrlKey &&
      !(event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement)
    ) {
      event.preventDefault();
      input.focus();
    }
  });

  const links = new Map(
    [...contents.querySelectorAll("a")].map((link) => [link.hash.slice(1), link]),
  );
  let queued = false;
  function markCurrent() {
    queued = false;
    const line = window.innerHeight * 0.35;
    let current = chapters[0];
    for (const chapter of chapters) {
      if (chapter.getBoundingClientRect().top <= line) current = chapter;
    }
    for (const [id, link] of links) {
      if (id === current?.id) link.setAttribute("aria-current", "true");
      else link.removeAttribute("aria-current");
    }
  }
  window.addEventListener(
    "scroll",
    () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(markCurrent);
    },
    { passive: true },
  );
  markCurrent();
})();
