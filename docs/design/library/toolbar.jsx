import React, { useEffect, useState } from "react";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

import { workspaceIdentities, workspaceIds } from "@/components/workspace-identity";

const themes = { light: "Paper", mid: "Stone (legacy)", dark: "Graphite" };
const collections = ["shared", ...workspaceIds, "today"];

function expand(entry) {
  entry
    ?.querySelector(':scope > [data-slot="collapsible"] > button[aria-expanded="false"]')
    ?.click();
}

export function LibraryToolbar({ applyTheme, filterLibrary }) {
  const [theme, setTheme] = useState(document.documentElement.dataset.nohmiTheme);
  const [collection, setCollection] = useState("");
  const [query, setQuery] = useState("");
  useEffect(() => {
    function reveal() {
      const entry = document.getElementById(location.hash.slice(1));
      if (!entry?.classList.contains("component")) return;
      const family = entry.closest(".family").dataset.collection || "shared";
      setCollection(family);
      setQuery("");
      filterLibrary(family, "");
      expand(entry);
      entry.scrollIntoView();
    }
    reveal();
    window.addEventListener("hashchange", reveal);
    return () => window.removeEventListener("hashchange", reveal);
  }, [filterLibrary]);
  return (
    <div className="flex flex-wrap items-end gap-3">
      <ToggleGroup
        type="single"
        aria-label="Preview theme"
        value={theme}
        onValueChange={(value) => {
          if (!value) return;
          setTheme(value);
          applyTheme(value);
        }}
      >
        {Object.entries(themes).map(([value, label]) => (
          <ToggleGroupItem key={value} value={value}>
            {label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <NativeSelect
        id="collection"
        aria-label="Component collection"
        value={collection}
        onChange={(event) => {
          const value = event.target.value;
          setCollection(value);
          filterLibrary(value, query);
          const first = document.querySelector(".family:not([hidden]) .component:not([hidden])");
          expand(first);
        }}
      >
        <NativeSelectOption value="">all components</NativeSelectOption>
        {collections.map((value) => (
          <NativeSelectOption key={value} value={value}>
            {workspaceIdentities[value]?.label ?? (value === "today" ? "Today" : value)}
          </NativeSelectOption>
        ))}
      </NativeSelect>
      <Field className="min-w-40 flex-1">
        <FieldLabel htmlFor="component-query">find a component</FieldLabel>
        <Input
          id="component-query"
          type="search"
          value={query}
          placeholder="Search by name or use"
          onChange={(event) => {
            setQuery(event.target.value);
            filterLibrary(collection, event.target.value);
          }}
        />
      </Field>
    </div>
  );
}
