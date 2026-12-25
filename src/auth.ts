import { createHmac } from "node:crypto";

/**
 * Request signing for the WebSupport REST API.
 *
 * Official spec (https://rest.websupport.sk/docs/v1.intro and https://rest.websupport.sk/v2/docs/intro):
 * - HTTP Basic auth: username = API key, password = hex HMAC-SHA1 of the canonical request, keyed with the secret.
 * - Canonical request: `{METHOD} {path} {unix timestamp}`.
 * - A date header carrying the same timestamp, ISO 8601 *basic* format in GMT: `YYYYMMDDTHHMMSSZ`.
 *   v1 names it `Date`, v2 names it `X-Date`.
 *
 * Query string: the prose example in both intros shows the query inside the canonical path
 * (`GET /v1/some/url?attributes=123&some=aaa 1548240417`), but every official code sample signs
 * `$path` only, and the official v2 Swagger UI signs `url.pathname` (which excludes the query).
 * We therefore sign the path WITHOUT the query string. See README "Authentication" for details.
 */

export type ApiVersion = "v1" | "v2";

export interface SignRequestInput {
  method: string;
  /** Request path, e.g. `/v1/user/self`. Any query string is stripped before signing. */
  path: string;
  /** Unix timestamp in seconds; must be the same instant as the date header. */
  unixSeconds: number;
  apiKey: string;
  secret: string;
  version: ApiVersion;
}

export interface SignedRequest {
  /** `Basic base64(apiKey:signature)` */
  authorization: string;
  /** `Date` for v1, `X-Date` for v2. */
  dateHeaderName: "Date" | "X-Date";
  /** `YYYYMMDDTHHMMSSZ` in UTC. */
  dateHeaderValue: string;
  /** The exact string that was signed (contains no secret). */
  canonicalString: string;
  /** Lowercase hex HMAC-SHA1. */
  signature: string;
}

/** Returns the path without its query string (and without a fragment, defensively). */
export function pathForSignature(path: string): string {
  const q = path.search(/[?#]/);
  return q === -1 ? path : path.slice(0, q);
}

export function canonicalRequest(method: string, path: string, unixSeconds: number): string {
  if (!Number.isInteger(unixSeconds) || unixSeconds <= 0) {
    throw new RangeError(`unixSeconds must be a positive integer, got ${unixSeconds}`);
  }
  return `${method.toUpperCase()} ${pathForSignature(path)} ${unixSeconds}`;
}

export function hmacSha1Hex(secret: string, message: string): string {
  return createHmac("sha1", secret).update(message, "utf8").digest("hex");
}

const pad = (n: number, width = 2): string => String(n).padStart(width, "0");

/** Formats a unix timestamp (seconds) as ISO 8601 basic UTC: `YYYYMMDDTHHMMSSZ`. */
export function formatDateHeader(unixSeconds: number): string {
  const d = new Date(unixSeconds * 1000);
  if (Number.isNaN(d.getTime())) throw new RangeError(`Invalid unixSeconds: ${unixSeconds}`);
  return (
    `${pad(d.getUTCFullYear(), 4)}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}` +
    `T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`
  );
}

export function dateHeaderNameFor(version: ApiVersion): "Date" | "X-Date" {
  return version === "v2" ? "X-Date" : "Date";
}

export function signRequest(input: SignRequestInput): SignedRequest {
  const canonicalString = canonicalRequest(input.method, input.path, input.unixSeconds);
  const signature = hmacSha1Hex(input.secret, canonicalString);
  const authorization = `Basic ${Buffer.from(`${input.apiKey}:${signature}`, "utf8").toString("base64")}`;
  return {
    authorization,
    dateHeaderName: dateHeaderNameFor(input.version),
    dateHeaderValue: formatDateHeader(input.unixSeconds),
    canonicalString,
    signature,
  };
}
