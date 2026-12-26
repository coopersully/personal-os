import { useEffect, useState } from "react";
import { loadedWebHost, loadWebHost, type WebHostModule } from "../../navigation/web-host-loader";

/** The web host, loaded on first use only; a failed load reaches the error boundary. */
export function useWebHost(): WebHostModule | null {
  const [host, setHost] = useState(loadedWebHost);
  const [failure, setFailure] = useState<unknown>(null);
  useEffect(() => {
    if (host) return;
    let current = true;
    loadWebHost().then(
      (loaded) => current && setHost(() => loaded),
      (error: unknown) => current && setFailure(() => error),
    );
    return () => {
      current = false;
    };
  }, [host]);
  if (failure) throw failure;
  return host;
}
