/** Error raised when the WebSupport API answers with a non-2xx status or an unreadable body. */
export class WebSupportApiError extends Error {
  readonly status: number;
  readonly method: string;
  readonly path: string;
  /** Parsed response body (JSON object) or raw text, if any. */
  readonly body: unknown;

  constructor(message: string, init: { status: number; method: string; path: string; body?: unknown }) {
    super(message);
    this.name = "WebSupportApiError";
    this.status = init.status;
    this.method = init.method;
    this.path = init.path;
    this.body = init.body;
  }
}

/** Error raised when credentials are missing at the moment a tool needs them. */
export class WebSupportConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WebSupportConfigError";
  }
}

/** Extracts a human-readable message from v1 (`{code,message}`) or v2 (`{title,detail,...}`) error bodies. */
export function extractApiMessage(body: unknown): string | undefined {
  if (typeof body === "string") return body.trim() || undefined;
  if (!body || typeof body !== "object") return undefined;
  const b = body as Record<string, unknown>;
  for (const key of ["message", "detail", "title", "error"]) {
    const v = b[key];
    if (typeof v === "string" && v.trim()) return v;
  }
  if (b.errors && typeof b.errors === "object") {
    try {
      return JSON.stringify(b.errors);
    } catch {
      return undefined;
    }
  }
  return undefined;
}
