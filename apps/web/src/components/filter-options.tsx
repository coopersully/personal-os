import { useId, useRef, useState } from "react";
import { CheckIcon, type Icon, SearchIcon } from "./icons";
import { InputGroup, InputGroupAddon, InputGroupInput } from "./ui/input-group";

export type Choice = readonly [string, string];
export type MultipleChoice = { values: string[]; change: (values: string[]) => void };
/** Use repeated keys so display names containing punctuation round-trip. */
export function setChoices(params: URLSearchParams, key: string, values: string[]) {
  params.delete(key);
  for (const value of new Set(values)) if (value) params.append(key, value);
}

/** Keep keyboard focus in the query while the active option moves. */
export function FilterOptions({
  label,
  choices,
  selected,
  choose,
  multiple = false,
  icons,
}: {
  label: string;
  choices: readonly Choice[];
  selected: readonly string[];
  choose: (value: string, finish: boolean) => void;
  multiple?: boolean;
  icons?: Readonly<Record<string, Icon>> | undefined;
}) {
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const listId = useId();
  const list = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const needle = query.trim().toLocaleLowerCase();
  const matches = choices.filter(([, text]) => text.toLocaleLowerCase().includes(needle));
  const exact = matches.findIndex(([, text]) => text.toLocaleLowerCase() === needle);
  if (exact > 0) matches.unshift(...matches.splice(exact, 1));
  const active = Math.min(index, matches.length - 1);
  function move(next: number) {
    setIndex(next);
    list.current?.children[next]?.scrollIntoView?.({ block: "nearest" });
  }
  function pick(key: string, finish: boolean) {
    choose(key, finish);
    if (multiple && !finish) {
      setQuery("");
      move(0);
      field.current?.focus();
    }
  }
  return (
    <div className="filter-options">
      <InputGroup className="rounded-full">
        <InputGroupAddon>
          <SearchIcon aria-hidden />
        </InputGroupAddon>
        <InputGroupInput
          ref={field}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded="true"
          aria-controls={listId}
          aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
          aria-label={`Search ${label}`}
          placeholder={`Search ${label.toLowerCase()}…`}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            move(0);
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Enter") {
              event.preventDefault();
              const choice = matches[active];
              if (choice) pick(choice[0], !event.shiftKey);
            } else if ((event.key === "ArrowDown" || event.key === "ArrowUp") && matches.length) {
              event.preventDefault();
              move(
                (active + (event.key === "ArrowDown" ? 1 : -1) + matches.length) % matches.length,
              );
            }
          }}
        />
      </InputGroup>
      <div role="listbox" ref={list} id={listId} aria-label={label} aria-multiselectable={multiple}>
        {matches.map(([key, text], i) => {
          const Glyph = icons?.[key];
          const checked = selected.includes(key);
          return (
            <button
              key={key}
              id={`${listId}-${i}`}
              type="button"
              role="option"
              aria-selected={checked}
              tabIndex={-1}
              data-current={active === i}
              onPointerMove={(e) => {
                if (e.pointerType === "mouse") setIndex(i);
              }}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => pick(key, !multiple)}
            >
              {Glyph && <Glyph aria-hidden />}
              <span>{text}</span>
              {checked && <CheckIcon aria-hidden />}
            </button>
          );
        })}
      </div>
      {!matches.length && <p className="px-2 text-sm text-muted-foreground">No matching choices</p>}
    </div>
  );
}
