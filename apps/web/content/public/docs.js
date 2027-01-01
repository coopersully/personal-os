// Search, copy buttons and "on this page" for the docs. Every page reads the same without it.
(() => {
  const dialog = document.querySelector("[data-docs-dialog]");
  const openers = document.querySelectorAll("[data-docs-search]");

  if (dialog?.showModal) {
    const input = dialog.querySelector("input");
    const results = dialog.querySelector("[role=listbox]");
    const status = dialog.querySelector("[role=status]");
    const fillers = new Set(
      "a an and are can do does for from how i in is it my of on or the this to what when where which why with you your".split(
        " ",
      ),
    );
    let index;
    let loading;
    let chosen = -1;

    const fold = (text) =>
      text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[’‘]/g, "'");
    const load = () => {
      loading ??= fetch("/docs/search-index.json")
        .then((response) => {
          if (!response.ok) throw new Error(String(response.status));
          return response.json();
        })
        .then((entries) => {
          index = entries.map((entry) => ({
            ...entry,
            page: fold(entry.p),
            heading: fold(entry.h ?? ""),
            text: fold(entry.t),
            keywords: fold(entry.k ?? ""),
          }));
        })
        .catch(() => {
          loading = undefined;
        });
      return loading;
    };

    // Where a word starts. "task" finds "tasks", and "ask" doesn't find "task".
    const at = (text, term) => {
      for (let from = text.indexOf(term); from >= 0; from = text.indexOf(term, from + 1))
        if (from === 0 || !/[\p{L}\p{N}]/u.test(text[from - 1])) return from;
      return -1;
    };
    // "subscriptions" should find "subscription", and "syncing" "sync". What is left has to be long
    // enough to still mean the word: "notes" becomes "note", never "not".
    const stem = (word) => {
      for (const ending of [/ies$/, /(?:ing|ed)$/, /(?<=s|x|z|ch|sh)es$/, /s$/]) {
        const short = word.replace(ending, "");
        if (short !== word && short.length >= 4) return short;
      }
      return word;
    };

    function score(entry, terms, every) {
      let total = 0;
      for (const term of terms) {
        let best = 0;
        if (at(entry.heading, term) >= 0) best = 12;
        if (at(entry.page, term) >= 0) best = Math.max(best, entry.h ? 6 : 14);
        if (at(entry.keywords, term) >= 0) best = Math.max(best, 8);
        if (at(entry.text, term) >= 0) best = Math.max(best, 3);
        if (!best && every) return 0;
        total += best;
      }
      // The guides come before essays and policies that mention the same words.
      return total && (entry.r ? total / 2 : total);
    }

    function find(query) {
      const words = fold(query).match(/[\p{L}\p{N}][\p{L}\p{N}'_.]*/gu) ?? [];
      const useful = words.filter((word) => !fillers.has(word));
      const terms = (useful.length ? useful : words).map(stem);
      if (!terms.length) return { terms, found: [] };
      const rank = (every) =>
        index
          .map((entry) => ({ entry, points: score(entry, terms, every) }))
          .filter(({ points }) => points > 0)
          .sort((a, b) => b.points - a.points)
          .slice(0, 12);
      const all = rank(true);
      return { terms, found: (all.length ? all : rank(false)).map(({ entry }) => entry) };
    }

    // Folding can change a string's length, so the marks go on only when it didn't.
    function marked(text, terms) {
      const folded = fold(text);
      const spans = [];
      if (folded.length === text.length)
        for (const term of terms) {
          const from = at(folded, term);
          if (from >= 0) spans.push([from, from + term.length]);
        }
      spans.sort((a, b) => a[0] - b[0]);
      const nodes = [];
      let end = 0;
      for (const [from, to] of spans) {
        if (from < end) continue;
        nodes.push(text.slice(end, from));
        const mark = document.createElement("mark");
        mark.textContent = text.slice(from, to);
        nodes.push(mark);
        end = to;
      }
      nodes.push(text.slice(end));
      return nodes;
    }

    function snippet(entry, terms) {
      const first = Math.min(
        ...terms.map((term) => at(entry.text, term)).filter((from) => from >= 0),
        entry.t.length,
      );
      if (first === entry.t.length) return entry.t.slice(0, 140);
      const start = first > 50 ? entry.t.indexOf(" ", first - 50) + 1 : 0;
      return `${start ? "… " : ""}${entry.t.slice(start, start + 140)}`;
    }

    function choose(next) {
      const options = [...results.querySelectorAll("[role=option]")];
      chosen = options.length ? (next + options.length) % options.length : -1;
      for (const [at, option] of options.entries())
        option.setAttribute("aria-selected", String(at === chosen));
      if (chosen < 0) input.removeAttribute("aria-activedescendant");
      else {
        input.setAttribute("aria-activedescendant", options[chosen].id);
        options[chosen].scrollIntoView({ block: "nearest" });
      }
    }

    function part(tag, className, ...children) {
      const node = document.createElement(tag);
      node.className = className;
      node.append(...children);
      return node;
    }

    async function show() {
      const query = input.value.trim();
      if (!index) {
        if (query) status.textContent = "Loading…";
        await load();
        if (!index) {
          status.textContent = "Search couldn’t load. Check your connection and type again.";
          return;
        }
      }
      // Typing went on while the words were loading.
      if (query !== input.value.trim()) return;
      const { terms, found } = find(query);
      results.replaceChildren(
        ...found.map((entry, number) => {
          const link = part(
            "a",
            "docs-search__result",
            part("span", "docs-search__place", entry.h ? `${entry.g} · ${entry.p}` : entry.g),
            part("span", "docs-search__title", ...marked(entry.h ?? entry.p, terms)),
            part("span", "docs-search__words", ...marked(snippet(entry, terms), terms)),
          );
          link.href = entry.u;
          link.id = `docs-search-${number}`;
          link.setAttribute("role", "option");
          link.tabIndex = -1;
          return link;
        }),
      );
      input.setAttribute("aria-expanded", String(found.length > 0));
      status.textContent = !query
        ? ""
        : found.length
          ? `${found.length} ${found.length === 1 ? "result" : "results"}`
          : `Nothing matches “${query}”. Try one word, or ask support.`;
      choose(found.length ? 0 : -1);
    }

    function open() {
      if (!dialog.open) dialog.showModal();
      input.select();
      load();
    }

    for (const opener of openers) {
      opener.hidden = false;
      opener.addEventListener("click", open);
      opener.addEventListener("pointerenter", load, { once: true });
    }
    addEventListener("keydown", (event) => {
      if (event.isComposing || event.altKey) return;
      const typing = event.target.closest?.("input, textarea, select, [contenteditable]");
      const command = (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k";
      const slash = event.key === "/" && !event.metaKey && !event.ctrlKey && !typing;
      if (!command && !slash) return;
      event.preventDefault();
      open();
    });
    input.addEventListener("input", show);
    input.addEventListener("keydown", (event) => {
      if (event.isComposing) return;
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        choose(chosen + (event.key === "ArrowDown" ? 1 : -1));
      } else if (event.key === "Enter") {
        event.preventDefault();
        results.querySelector('[aria-selected="true"]')?.click();
      }
    });
    results.addEventListener("click", (event) => {
      if (event.target.closest("a") && !event.metaKey && !event.ctrlKey) dialog.close();
    });
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) dialog.close();
    });
  }

  if (navigator.clipboard)
    for (const block of document.querySelectorAll(".docs-prose pre")) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "docs-copy";
      button.textContent = "Copy";
      button.addEventListener("click", async () => {
        const words = block.querySelector("code").textContent.trim();
        button.textContent = await navigator.clipboard.writeText(words).then(
          () => "Copied",
          () => "Couldn’t copy",
        );
        setTimeout(() => {
          button.textContent = "Copy";
        }, 2000);
      });
      block.append(button);
    }

  // The contents list scrolls by itself, so the page you are on may start out of sight.
  const side = document.querySelector(".docs-side");
  const here = side?.querySelector('[aria-current="page"]');
  if (here && here.offsetParent) {
    const below = here.getBoundingClientRect().bottom - side.getBoundingClientRect().bottom;
    if (below > 0) side.scrollTop = below + side.clientHeight / 2;
  }

  const rail = [...document.querySelectorAll(".docs-rail a")];
  if (rail.length) {
    const headings = rail.map((link) => document.getElementById(link.hash.slice(1)));
    let waiting = false;
    const mark = () => {
      waiting = false;
      const passed = headings.findLastIndex((node) => node?.getBoundingClientRect().top < 160);
      const ended = innerHeight + scrollY >= document.documentElement.scrollHeight - 4;
      const current = ended ? rail.length - 1 : passed;
      for (const [at, link] of rail.entries())
        if (at === current) link.setAttribute("aria-current", "true");
        else link.removeAttribute("aria-current");
    };
    addEventListener(
      "scroll",
      () => {
        if (!waiting) requestAnimationFrame(mark);
        waiting = true;
      },
      { passive: true },
    );
    mark();
  }
})();
