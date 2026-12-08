import React, { useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { ChevronDownIcon, ChevronRightIcon, InfoIcon } from "@/components/icons";
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogContent,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
  ResponsiveDialogTrigger,
} from "@/components/responsive-dialog";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { FieldLabel } from "@/components/ui/field";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";

export function mountSelect(select) {
  const label = select.closest("label") ?? select.labels[0];
  const options = [...select.options];
  const value = select.value;
  const props = Object.fromEntries([...select.attributes].map(({ name, value }) => [name, value]));
  select.remove();
  const host = document.createElement("span");
  host.className = "kit-select " + label.className;
  label.replaceWith(host);
  const shadow = host.attachShadow({ mode: "open" });
  const styles = document.createElement("link");
  styles.rel = "stylesheet";
  styles.href = "library/components.css";
  const root = document.createElement("div");
  shadow.append(styles, root);
  const id = props.id || "choice";
  flushSync(() =>
    createRoot(root).render(
      <div className="flex items-center gap-2">
        <FieldLabel htmlFor={id}>{label.textContent.trim()}</FieldLabel>
        <NativeSelect {...props} id={id} defaultValue={value}>
          {options.map((option) => (
            <NativeSelectOption key={option.value} value={option.value}>
              {option.text}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </div>,
    ),
  );
  return shadow.querySelector("select");
}

const paletteGroups = [
  ["Surfaces and text", ["background", "foreground", "card", "muted", "muted-foreground"]],
  ["Controls and focus", ["primary", "primary-foreground", "accent", "border", "input", "ring"]],
  ["Status", ["destructive", "destructive-foreground"]],
  ["Charts", ["chart-1", "chart-2", "chart-3", "chart-4", "chart-5"]],
];

function PaletteReference({ style }) {
  return paletteGroups.map(([name, tokens]) => (
    <div className="kit-token-group" key={name}>
      <h3>{name}</h3>
      {name === "Surfaces and text" && (
        <div className="kit-pair-examples">
          <span>Page text</span>
          <span>Secondary text</span>
        </div>
      )}
      {name === "Controls and focus" && (
        <fieldset className="kit-control-examples" aria-label="Control appearance samples">
          <span>Save</span>
          <span>Focused field</span>
        </fieldset>
      )}
      {name === "Status" && <span className="kit-status-example">Delete</span>}
      <dl className="kit-token-values">
        {tokens.map((token) => (
          <React.Fragment key={token}>
            <dt>
              <i aria-hidden="true" style={{ backgroundColor: "var(--" + token + ")" }} />
              {token}
            </dt>
            <dd>
              {style
                .getPropertyValue("--" + token)
                .trim()
                .toUpperCase()}
            </dd>
          </React.Fragment>
        ))}
      </dl>
    </div>
  ));
}

function KitInspector({ label, title, portal, theme, contextual, children }) {
  return (
    <ResponsiveDialog container={portal}>
      <ResponsiveDialogTrigger
        className={contextual ? "kit-info" : "kit-disclosure"}
        aria-label={contextual ? label : undefined}
        title={contextual ? label : undefined}
      >
        {contextual ? (
          <InfoIcon aria-hidden="true" />
        ) : (
          <>
            {label}
            <ChevronRightIcon aria-hidden="true" />
          </>
        )}
      </ResponsiveDialogTrigger>
      <ResponsiveDialogContent data-nohmi-theme={theme} aria-describedby={undefined}>
        <ResponsiveDialogHeader>
          <ResponsiveDialogTitle>{title}</ResponsiveDialogTitle>
        </ResponsiveDialogHeader>
        <ResponsiveDialogBody>{children}</ResponsiveDialogBody>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}

export function mountKitInspectors() {
  const portal = document.createElement("div");
  portal.dataset.kitPortal = "";
  document.body.append(portal);
  document.querySelectorAll("a.theme-library").forEach((link) => {
    const icon = document.createElement("span");
    icon.setAttribute("aria-hidden", "true");
    link.append(icon);
    createRoot(icon).render(<ChevronRightIcon />);
  });
  document.querySelectorAll("[data-color-values]").forEach((host) => {
    const card = host.closest(".palette");
    const theme = card.dataset.nohmiTheme;
    const name = card.querySelector("h3").textContent;
    const style = getComputedStyle(card);
    createRoot(host).render(
      <KitInspector
        contextual
        label={"View " + name + " color values"}
        title={name + " color values"}
        portal={portal}
        theme={theme}
      >
        <PaletteReference style={style} />
      </KitInspector>,
    );
  });
  document.querySelectorAll("details:not(.component)").forEach((details) => {
    const summary = details.querySelector(":scope > summary");
    const label = summary.textContent;
    const component = details.closest(".component");
    const title = component
      ? component.querySelector("summary strong").textContent + " · " + label
      : label;
    summary.remove();
    const content = Array.from(details.childNodes);
    const host = document.createElement("div");
    host.className = details.className;
    if (details.id) host.id = details.id;
    host.dataset.kitInspector = "";
    if (component) component.dataset.sourceText = details.textContent;
    details.replaceWith(host);
    flushSync(() =>
      createRoot(host).render(
        <KitInspector label={label} title={title} portal={portal}>
          <div
            className="kit-reference"
            ref={(node) => {
              if (node) node.replaceChildren(...content);
            }}
          />
        </KitInspector>,
      ),
    );
  });
}

function Disclosure({ summary, nodes, initiallyOpen, entry }) {
  const [open, setOpen] = useState(initiallyOpen);
  const body = useRef(null);
  useLayoutEffect(() => {
    body.current.append(...nodes);
  }, [nodes]);
  useLayoutEffect(() => {
    if (open && entry.classList.contains("component")) {
      const frame = requestAnimationFrame(() => window.mount(entry));
      return () => cancelAnimationFrame(frame);
    }
  }, [open, entry]);
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger className="kit-disclosure">
        <span
          className="kit-disclosure-label"
          ref={(node) => {
            if (node)
              node.replaceChildren(
                ...Array.from(summary.childNodes, (child) => child.cloneNode(true)),
              );
          }}
        />
        <ChevronDownIcon aria-hidden="true" />
      </CollapsibleTrigger>
      <CollapsibleContent forceMount hidden={!open}>
        <div ref={body} />
      </CollapsibleContent>
    </Collapsible>
  );
}

export function mountDisclosures() {
  // The catalog is a browsable list of peer component headings.
  [...document.querySelectorAll("details.component")].forEach((details, i) => {
    const summary = details.querySelector(":scope > summary");
    const entry = document.createElement("div");
    entry.className = details.className;
    if (details.id) entry.id = details.id;
    Object.assign(entry.dataset, details.dataset);
    entry.dataset.title = summary.querySelector("strong")?.textContent ?? summary.textContent;
    summary.remove();
    const nodes = [...details.childNodes];
    details.replaceWith(entry);
    flushSync(() =>
      createRoot(entry, { identifierPrefix: "kit-" + i + "-" }).render(
        <Disclosure entry={entry} summary={summary} nodes={nodes} initiallyOpen={details.open} />,
      ),
    );
  });
}
