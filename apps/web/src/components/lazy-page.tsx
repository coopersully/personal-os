import {
  Component,
  type ComponentType,
  type ErrorInfo,
  type LazyExoticComponent,
  lazy,
  type ReactNode,
} from "react";
import { toast } from "sonner";
import { CircleAlertIcon } from "./icons";
import { Button } from "./ui/button";

export const pageChunkErrorTitle = "Couldn’t load this page.";
const pageChunkErrorId = "page-chunk-unavailable";

type Loader<P> = () => Promise<ComponentType<P>>;

/**
 * A page body that loads with the route that renders it. When its chunk cannot be fetched
 * (offline, or a deploy removed the file), the page shows a recovery state and a Sonner error;
 * Try again fetches the chunk again. The caller still supplies the Suspense loading state.
 */
export function lazyPage<P extends object>(load: Loader<P>, compact = false): ComponentType<P> {
  const create = () => lazy(() => load().then((component) => ({ default: component })));
  let body: LazyExoticComponent<ComponentType<P>> = create();
  // biome-ignore lint/correctness/noComponentHookFactories: lazyPage runs once at module scope, like React.lazy, so each page keeps one stable component.
  function LazyPage(props: P) {
    return (
      <PageChunkBoundary
        compact={compact}
        retry={() => {
          // React keeps a rejected lazy component rejected; a new one fetches the chunk again.
          body = create();
        }}
        render={() => {
          const Body = body as ComponentType<P>;
          return <Body {...props} />;
        }}
      />
    );
  }
  return LazyPage;
}

type BoundaryProps = { compact: boolean; retry: () => void; render: () => ReactNode };

export class PageChunkBoundary extends Component<BoundaryProps, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override componentDidCatch(_error: unknown, _info: ErrorInfo) {
    toast.error(pageChunkErrorTitle, {
      id: pageChunkErrorId,
      description: "Check your connection, then try again.",
    });
  }

  private readonly tryAgain = () => {
    toast.dismiss(pageChunkErrorId);
    this.props.retry();
    this.setState({ failed: false });
  };

  override render() {
    if (!this.state.failed) return this.props.render();
    return (
      <section
        aria-label="Page unavailable"
        className={
          this.props.compact
            ? "flex flex-col items-center gap-2 p-3 text-center"
            : "flex flex-col items-center gap-4 py-8 text-center"
        }
      >
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <CircleAlertIcon className="size-4 shrink-0" aria-hidden="true" />
          <span>{pageChunkErrorTitle}</span>
        </div>
        <Button
          variant="default"
          size={this.props.compact ? "sm" : "default"}
          onClick={this.tryAgain}
        >
          Try again
        </Button>
      </section>
    );
  }
}
