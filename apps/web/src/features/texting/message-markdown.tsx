import { Children, Fragment, isValidElement, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

// GFM produces a thead and tbody with one header cell per column.
function cellContents(element: ReactNode) {
  return isValidElement<{ children?: ReactNode }>(element) ? element.props.children : null;
}

function elementChildren(element: ReactNode) {
  return Children.toArray(cellContents(element)).filter(isValidElement);
}

function ChatTable({ children }: { children?: ReactNode }) {
  const [head, body] = Children.toArray(children).filter(isValidElement);
  const headers = elementChildren(elementChildren(head)[0]);
  const rows = elementChildren(body);
  if (!rows.length)
    return (
      <p>
        {headers.map((cell, i) => (
          <Fragment key={cell.key}>
            {i > 0 && " · "}
            {cellContents(cell)}
          </Fragment>
        ))}
      </p>
    );
  return (
    <div className="chat-table" data-wide={headers.length > 4 || undefined}>
      <table>{children}</table>
      <div className="chat-table-rows">
        {rows.map((row) => (
          <dl key={row.key}>
            {elementChildren(row).map((cell, index) => (
              <div key={cell.key}>
                <dt>{cellContents(headers[index])}</dt>
                <dd>{cellContents(cell)}</dd>
              </div>
            ))}
          </dl>
        ))}
      </div>
    </div>
  );
}

export function MessageMarkdown({ text }: { text: string }) {
  return (
    <div className="chat-markdown rich-event-notes">
      <ReactMarkdown
        skipHtml
        remarkPlugins={[remarkGfm]}
        components={{
          table: ChatTable,
          a: ({ href, children }) => (
            <a href={href} rel="noopener noreferrer" target="_blank">
              {children}
            </a>
          ),
          img: ({ alt }) => <span>{alt}</span>,
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}
