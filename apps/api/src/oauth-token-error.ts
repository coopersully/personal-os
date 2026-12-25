import { AppError } from "./errors.js";

export type OAuthTokenError = {
  error: "invalid_grant" | "invalid_request" | "unsupported_grant_type";
  error_description: string;
};

/**
 * The RFC 6749 body for a refused token request. MCP clients read `error` to tell an ended grant,
 * which needs a new sign-in, from a temporary fault, which does not. Anything else returns
 * undefined and keeps its normal error response.
 */
export function oauthTokenError(error: unknown): OAuthTokenError | undefined {
  if (!(error instanceof AppError)) return undefined;
  if (error.code === "unauthorized" || error.code === "forbidden")
    return { error: "invalid_grant", error_description: error.message };
  if (error.code === "invalid_request")
    return { error: "invalid_request", error_description: error.message };
  return undefined;
}
