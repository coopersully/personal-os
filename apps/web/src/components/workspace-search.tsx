import { useSearchParams } from "react-router-dom";
import { SearchIcon } from "@/components/icons";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { ExpandableSearch } from "./expandable-search";

export function WorkspaceSearch({
  label,
  placeholder = label,
}: {
  label: string;
  placeholder?: string;
}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const search = workspaceSearchFromParams(searchParams);

  const updateSearch = (value: string) => {
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (value.trim()) next.set("q", value);
        else next.delete("q");
        return next;
      },
      { replace: true },
    );
  };

  return (
    <ExpandableSearch label={label} value={search} onClear={() => updateSearch("")}>
      <InputGroup className="workspace-topbar__search page-search">
        <InputGroupAddon>
          <SearchIcon aria-hidden="true" />
        </InputGroupAddon>
        <InputGroupInput
          aria-label={label}
          onChange={(event) => updateSearch(event.currentTarget.value)}
          placeholder={placeholder}
          type="search"
          value={search}
        />
      </InputGroup>
    </ExpandableSearch>
  );
}

export function workspaceSearchFromParams(searchParams: URLSearchParams): string {
  return searchParams.get("q") ?? "";
}

export function workspaceViewPath(
  pathname: string,
  searchParams: URLSearchParams,
  view?: string,
): string {
  const next = new URLSearchParams();
  const search = workspaceSearchFromParams(searchParams);
  if (search.trim()) next.set("q", search);
  if (view) next.set("view", view);
  const query = next.toString();
  return query ? `${pathname}?${query}` : pathname;
}
