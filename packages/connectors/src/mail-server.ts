import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import type { MailServerEndpoint } from "@personal-os/domain";
import { ConnectorError } from "./failures.js";
import { PROVIDER_REQUEST_TIMEOUT_MS } from "./http.js";

/** A resolved endpoint: connect to `address`, verify TLS against `host`. */
export type ResolvedMailServerEndpoint = MailServerEndpoint & { address: string };

export type MailHostLookup = (host: string) => Promise<Array<{ address: string; family: number }>>;

const nonPublic = new BlockList();
for (const [network, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const)
  nonPublic.addSubnet(network, prefix, "ipv4");
for (const [network, prefix] of [
  ["::", 128],
  ["::1", 128],
  ["64:ff9b::", 96],
  // Local-use NAT64 (RFC 8215) and 6to4 (RFC 3056) embed IPv4 addresses, private ones included.
  ["64:ff9b:1::", 48],
  ["100::", 64],
  ["2002::", 16],
  ["2001:db8::", 32],
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8],
] as const)
  nonPublic.addSubnet(network, prefix, "ipv6");

/** True only for globally routable unicast addresses, including IPv4-mapped IPv6. */
export function isPublicMailServerAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return !nonPublic.check(address, "ipv4");
  if (family !== 6) return false;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address)?.[1];
  if (mapped) return !nonPublic.check(mapped, "ipv4");
  return !nonPublic.check(address, "ipv6");
}

/* v8 ignore start -- the system resolver is replaced in tests */
const systemLookup: MailHostLookup = (host) => lookup(host, { all: true, verbatim: true });
/* v8 ignore stop */

/**
 * Resolves a person-supplied mail server once and pins the connection to that address, so a
 * host cannot point nohmi at its own network (or rebind between check and connect). Any
 * non-public answer rejects the endpoint: a split-horizon name is not a public mail server.
 */
export async function resolveMailServerEndpoint(
  endpoint: MailServerEndpoint,
  options: { codePrefix: string; label: string; lookupHost?: MailHostLookup },
): Promise<ResolvedMailServerEndpoint> {
  const rejected = (code: string, message: string) =>
    new ConnectorError({
      category: "configuration",
      code: `${options.codePrefix}_mail_server_${code}`,
      disposition: "reconnect",
      message,
    });
  if (isIP(endpoint.host)) throw rejected("host_invalid", "Use the mail server's host name.");
  let timer: NodeJS.Timeout | undefined;
  let answers: Array<{ address: string; family: number }>;
  try {
    answers = await Promise.race([
      (options.lookupHost ?? systemLookup)(endpoint.host),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(
          () => reject(new Error("Mail server lookup timed out.")),
          PROVIDER_REQUEST_TIMEOUT_MS,
        );
      }),
    ]);
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code;
    if (code === "ENOTFOUND" || code === "ENODATA")
      throw rejected("not_found", `${options.label} host name could not be found.`);
    throw new ConnectorError({
      category: "transport",
      code: `${options.codePrefix}_mail_server_lookup_failed`,
      disposition: "retry",
      message: `${options.label} is temporarily unavailable.`,
      transportCause: error,
    });
  } finally {
    clearTimeout(timer);
  }
  if (answers.length === 0)
    throw rejected("not_found", `${options.label} host name could not be found.`);
  if (!answers.every((answer) => isPublicMailServerAddress(answer.address)))
    throw rejected("host_not_public", `${options.label} must be a public mail server.`);
  return { ...endpoint, address: (answers[0] as { address: string }).address };
}
