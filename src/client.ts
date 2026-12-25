import { signRequest, type ApiVersion } from "./auth.js";
import { WebSupportApiError, WebSupportConfigError, extractApiMessage } from "./errors.js";

export const DEFAULT_BASE_URL = "https://rest.websupport.sk";

export type QueryScalar = string | number | boolean;
/** Nested query object, serialized as OpenAPI deepObject: `filters[name]=x`, `filters[type][]=A`. */
export type QueryDeepObject = Record<string, QueryScalar | QueryScalar[] | undefined | null>;
export type QueryValue = QueryScalar | QueryScalar[] | QueryDeepObject | undefined | null;
export type Query = Record<string, QueryValue>;

export interface Credentials {
  apiKey: string;
  secret: string;
}

export interface WebSupportClientOptions {
  /** Defaults to `process.env`. Read lazily, on the first authenticated request. */
  env?: Record<string, string | undefined>;
  baseUrl?: string;
  fetch?: typeof fetch;
  /** Clock returning unix seconds. Injectable for tests. */
  now?: () => number;
  timeoutMs?: number;
  userAgent?: string;
  /** Appended to the missing-credentials error. Defaults to the stdio/env wording. */
  missingCredentialsHint?: string;
}

export interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "DELETE";
  /** Path starting with `/v1/` or `/v2/`. Path segments must already be encoded. */
  path: string;
  query?: Query;
  body?: unknown;
  /** Send signed auth headers (default true). Public endpoints may set false. */
  auth?: boolean;
}

const encode = (v: QueryScalar): string => encodeURIComponent(String(v));

/**
 * Serializes a query object. Brackets of deepObject keys stay literal (as the v2 OpenAPI declares
 * `style: deepObject`); keys and values are percent-encoded. `undefined`/`null` entries are skipped.
 */
export function buildQueryString(query: Query = {}): string {
  const pairs: string[] = [];
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null) continue;
    const k = encodeURIComponent(key);
    if (Array.isArray(value)) {
      for (const item of value) pairs.push(`${k}[]=${encode(item)}`);
    } else if (typeof value === "object") {
      for (const [ik, iv] of Object.entries(value)) {
        if (iv === undefined || iv === null) continue;
        const inner = encodeURIComponent(ik);
        if (Array.isArray(iv)) {
          for (const item of iv) pairs.push(`${k}[${inner}][]=${encode(item)}`);
        } else {
          pairs.push(`${k}[${inner}]=${encode(iv)}`);
        }
      }
    } else {
      pairs.push(`${k}=${encode(value)}`);
    }
  }
  return pairs.join("&");
}

/** Encodes one path segment and rejects values that could escape the intended path. */
export function pathSegment(value: string | number, name = "value"): string {
  const s = String(value).trim();
  if (!s) throw new WebSupportConfigError(`Path parameter "${name}" must not be empty.`);
  if (s === "." || s === ".." || /[/?#\\]/.test(s)) {
    throw new WebSupportConfigError(`Path parameter "${name}" contains invalid characters: ${JSON.stringify(s)}`);
  }
  return encodeURIComponent(s);
}

export function apiVersionOf(path: string): ApiVersion {
  if (path.startsWith("/v2/")) return "v2";
  if (path.startsWith("/v1/")) return "v1";
  throw new WebSupportConfigError(`Unsupported API path (must start with /v1/ or /v2/): ${path}`);
}

export class WebSupportClient {
  private readonly env: Record<string, string | undefined>;
  readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => number;
  private readonly timeoutMs: number;
  private readonly userAgent: string;
  private readonly missingCredentialsHint: string;

  constructor(options: WebSupportClientOptions = {}) {
    this.env = options.env ?? process.env;
    this.baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
    this.fetchImpl = options.fetch ?? globalThis.fetch;
    this.now = options.now ?? (() => Math.floor(Date.now() / 1000));
    this.timeoutMs = options.timeoutMs ?? 30_000;
    this.userAgent = options.userAgent ?? "websupport-mcp/0.1.0";
    this.missingCredentialsHint = options.missingCredentialsHint ?? "Set them in the MCP server environment.";
  }

  /** Resolves credentials from env. Throws a clear error only when a request actually needs them. */
  getCredentials(): Credentials {
    const apiKey = this.env.WEBSUPPORT_API_KEY?.trim();
    const secret = this.env.WEBSUPPORT_API_SECRET?.trim();
    const missing = [!apiKey && "WEBSUPPORT_API_KEY", !secret && "WEBSUPPORT_API_SECRET"].filter(Boolean);
    if (missing.length) {
      throw new WebSupportConfigError(
        `Missing WebSupport credentials: ${missing.join(", ")}. ${this.missingCredentialsHint}`,
      );
    }
    return { apiKey: apiKey!, secret: secret! };
  }

  /** User identifier for `/v1/user/:id/...` paths: `WEBSUPPORT_USER_ID` or `"self"`. */
  get userId(): string {
    const id = this.env.WEBSUPPORT_USER_ID?.trim();
    return id ? id : "self";
  }

  /** `/v1/user/{userId}` prefix with the user id encoded. */
  userPath(suffix = ""): string {
    return `/v1/user/${pathSegment(this.userId, "WEBSUPPORT_USER_ID")}${suffix}`;
  }

  /** Builds the request URL, headers and body without sending it (useful for tests). */
  buildRequest(options: RequestOptions): { url: string; init: RequestInit; canonicalString?: string } {
    const method = options.method ?? "GET";
    const version = apiVersionOf(options.path);
    const qs = buildQueryString(options.query);
    const url = `${this.baseUrl}${options.path}${qs ? `?${qs}` : ""}`;

    const headers: Record<string, string> = {
      Accept: "application/json",
      "User-Agent": this.userAgent,
    };
    let canonicalString: string | undefined;
    if (options.auth !== false) {
      const { apiKey, secret } = this.getCredentials();
      const signed = signRequest({
        method,
        path: options.path,
        unixSeconds: this.now(),
        apiKey,
        secret,
        version,
      });
      headers.Authorization = signed.authorization;
      headers[signed.dateHeaderName] = signed.dateHeaderValue;
      canonicalString = signed.canonicalString;
    }
    const init: RequestInit = { method, headers };
    if (options.body !== undefined) {
      headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(options.body);
    }
    return { url, init, canonicalString };
  }

  /** Sends a request and returns the parsed JSON body (or `null` for empty responses). */
  async request<T = unknown>(options: RequestOptions): Promise<T> {
    const method = options.method ?? "GET";
    const { url, init } = this.buildRequest(options);
    let response: Response;
    try {
      response = await this.fetchImpl(url, { ...init, signal: AbortSignal.timeout(this.timeoutMs) });
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      throw new WebSupportApiError(`Network error calling ${method} ${options.path}: ${reason}`, {
        status: 0,
        method,
        path: options.path,
      });
    }

    const text = await response.text();
    let body: unknown = null;
    if (text.trim()) {
      try {
        body = JSON.parse(text);
      } catch {
        body = text;
      }
    }

    if (!response.ok) {
      const detail = extractApiMessage(body);
      throw new WebSupportApiError(
        `WebSupport API ${method} ${options.path} failed with HTTP ${response.status}${detail ? `: ${detail}` : ""}`,
        { status: response.status, method, path: options.path, body },
      );
    }
    return body as T;
  }

  get<T = unknown>(path: string, query?: Query, auth = true): Promise<T> {
    return this.request<T>({ method: "GET", path, query, auth });
  }

  /** POST JSON to `path`. Empty 204 responses are returned as `null`. */
  post<T = unknown>(path: string, body?: unknown, query?: Query, auth = true): Promise<T> {
    return this.request<T>({ method: "POST", path, query, body, auth });
  }

  /** PUT JSON to `path`. Empty 204 responses are returned as `null`. */
  put<T = unknown>(path: string, body?: unknown, query?: Query): Promise<T> {
    return this.request<T>({ method: "PUT", path, query, body });
  }

  /** DELETE `path`. Empty 204 responses are returned as `null`. */
  delete<T = unknown>(path: string, query?: Query): Promise<T> {
    return this.request<T>({ method: "DELETE", path, query });
  }
}
