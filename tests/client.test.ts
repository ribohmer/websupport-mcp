import { describe, expect, it, vi } from "vitest";
import { WebSupportClient, buildQueryString, pathSegment } from "../src/client.js";
import { hmacSha1Hex } from "../src/auth.js";
import { WebSupportApiError, WebSupportConfigError } from "../src/errors.js";

const ENV = { WEBSUPPORT_API_KEY: "ak48l3h7-ak5d-qn4t-p8gc-b6fs8c3l", WEBSUPPORT_API_SECRET: "ajvkeo3y82ndsu2smvxy3o36496dcascksldncsq" };
const TS = 1548240417;

type Call = { url: string; init: RequestInit };

function mockFetch(status: number, body: string, headers: Record<string, string> = {}) {
  const calls: Call[] = [];
  const fn = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return new Response(body, { status, headers });
  });
  return { fn: fn as unknown as typeof fetch, calls };
}

const headersOf = (init: RequestInit) => init.headers as Record<string, string>;

describe("WebSupportClient credentials", () => {
  it("can be constructed without credentials", () => {
    expect(() => new WebSupportClient({ env: {} })).not.toThrow();
  });

  it("fails clearly only when an authenticated request is built", async () => {
    const { fn } = mockFetch(200, "{}");
    const c = new WebSupportClient({ env: {}, fetch: fn });
    await expect(c.get("/v1/user/self")).rejects.toBeInstanceOf(WebSupportConfigError);
    await expect(c.get("/v1/user/self")).rejects.toThrow(/WEBSUPPORT_API_KEY, WEBSUPPORT_API_SECRET/);
    expect(fn).not.toHaveBeenCalled();
  });

  it("reports the single missing variable", () => {
    const c = new WebSupportClient({ env: { WEBSUPPORT_API_KEY: "k" } });
    expect(() => c.getCredentials()).toThrow(/WEBSUPPORT_API_SECRET/);
    expect(() => c.getCredentials()).not.toThrow(/WEBSUPPORT_API_KEY,/);
  });

  it("defaults user id to 'self' and honours WEBSUPPORT_USER_ID", () => {
    expect(new WebSupportClient({ env: {} }).userPath("/service")).toBe("/v1/user/self/service");
    expect(new WebSupportClient({ env: { WEBSUPPORT_USER_ID: "123" } }).userPath()).toBe("/v1/user/123");
    expect(new WebSupportClient({ env: { WEBSUPPORT_USER_ID: "  " } }).userId).toBe("self");
  });
});

describe("WebSupportClient request construction", () => {
  it("signs v1 requests with Authorization and Date headers", async () => {
    const { fn, calls } = mockFetch(200, '{"id":1}');
    const c = new WebSupportClient({ env: ENV, fetch: fn, now: () => TS });
    const res = await c.get<{ id: number }>("/v1/user/self");
    expect(res).toEqual({ id: 1 });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe("https://rest.websupport.sk/v1/user/self");
    const h = headersOf(calls[0]!.init);
    expect(calls[0]!.init.method).toBe("GET");
    expect(h.Date).toBe("20190123T104657Z");
    expect(h["X-Date"]).toBeUndefined();
    expect(h.Accept).toBe("application/json");
    const decoded = Buffer.from(h.Authorization!.replace("Basic ", ""), "base64").toString("utf8");
    expect(decoded).toBe(`${ENV.WEBSUPPORT_API_KEY}:2a4fa1ba08073c56201f6052d476151947338bde`);
  });

  it("signs v2 requests with X-Date and excludes the query string from the signature", async () => {
    const { fn, calls } = mockFetch(200, "{}");
    const c = new WebSupportClient({ env: ENV, fetch: fn, now: () => 1700000000 });
    await c.get("/v2/service/example.sk/dns/record", { page: 1, rowsPerPage: 50 });
    expect(calls[0]!.url).toBe("https://rest.websupport.sk/v2/service/example.sk/dns/record?page=1&rowsPerPage=50");
    const h = headersOf(calls[0]!.init);
    expect(h["X-Date"]).toBe("20231114T221320Z");
    expect(h.Date).toBeUndefined();
    const decoded = Buffer.from(h.Authorization!.replace("Basic ", ""), "base64").toString("utf8");
    expect(decoded.split(":")[1]).toBe("3a9383b763d24c0b8449a09872dd2f83f611e6f9");
  });

  it("sends public requests without auth headers or credentials", async () => {
    const { fn, calls } = mockFetch(200, '{"status":"success"}');
    const c = new WebSupportClient({ env: {}, fetch: fn });
    await c.request({ method: "POST", path: "/v1/order/sk/validate/domain", body: { domain: "example.sk" }, auth: false });
    const h = headersOf(calls[0]!.init);
    expect(h.Authorization).toBeUndefined();
    expect(h.Date).toBeUndefined();
    expect(h["Content-Type"]).toBe("application/json");
    expect(calls[0]!.init.body).toBe('{"domain":"example.sk"}');
  });

  it("signs POST, PUT and DELETE with the method in the canonical request and sends a JSON body", async () => {
    const { fn, calls } = mockFetch(204, null as unknown as string);
    const c = new WebSupportClient({ env: ENV, fetch: fn, now: () => TS });
    expect(await c.post("/v1/user/self/order", { services: [{ type: "domain", domain: "example.sk" }] }, { dryRun: 1 })).toBeNull();
    expect(await c.put("/v2/service/12345/dns/record/9", { name: "@", content: "1.2.3.4" })).toBeNull();
    expect(await c.delete("/v2/service/12345/dns/record/9")).toBeNull();

    expect(calls.map((c) => c.init.method)).toEqual(["POST", "PUT", "DELETE"]);
    expect(calls[0]!.url).toBe("https://rest.websupport.sk/v1/user/self/order?dryRun=1");
    expect(headersOf(calls[0]!.init).Date).toBe("20190123T104657Z");
    expect(headersOf(calls[0]!.init)["Content-Type"]).toBe("application/json");
    expect(calls[0]!.init.body).toBe('{"services":[{"type":"domain","domain":"example.sk"}]}');
    expect(headersOf(calls[1]!.init)["X-Date"]).toBe("20190123T104657Z");
    expect(headersOf(calls[1]!.init)["Content-Type"]).toBe("application/json");
    expect(calls[1]!.init.body).toBe('{"name":"@","content":"1.2.3.4"}');
    expect(headersOf(calls[2]!.init)["X-Date"]).toBe("20190123T104657Z");
    expect(calls[2]!.init.body).toBeUndefined();

    const postAuth = Buffer.from(headersOf(calls[0]!.init).Authorization!.replace("Basic ", ""), "base64").toString("utf8");
    expect(postAuth.split(":")[1]).toBe(hmacSha1Hex(ENV.WEBSUPPORT_API_SECRET, "POST /v1/user/self/order 1548240417"));
  });

  it("supports a custom base URL", () => {
    const c = new WebSupportClient({ env: ENV, baseUrl: "https://rest.websupport.cz/" });
    expect(c.buildRequest({ path: "/v1/user/self" }).url).toBe("https://rest.websupport.cz/v1/user/self");
  });

  it("rejects paths outside /v1 and /v2", () => {
    const c = new WebSupportClient({ env: ENV });
    expect(() => c.buildRequest({ path: "/nic/update" })).toThrow(WebSupportConfigError);
  });
});

describe("WebSupportClient response handling", () => {
  it("maps v1 error bodies to WebSupportApiError", async () => {
    const { fn } = mockFetch(401, '{"code":401,"message":"Incorrect api key or signature."}');
    const c = new WebSupportClient({ env: ENV, fetch: fn });
    const err: any = await c.get("/v1/user/self").catch((e: any) => e);
    expect(err).toBeInstanceOf(WebSupportApiError);
    expect(err.status).toBe(401);
    expect(err.message).toContain("HTTP 401: Incorrect api key or signature.");
    expect(err.body).toEqual({ code: 401, message: "Incorrect api key or signature." });
  });

  it("maps v2 problem bodies to WebSupportApiError", async () => {
    const { fn } = mockFetch(404, '{"type":"/errors/httpException","status":404,"title":"Not found."}');
    const c = new WebSupportClient({ env: ENV, fetch: fn });
    await expect(c.get("/v2/service/x/dns/zone")).rejects.toThrow(/HTTP 404: Not found\./);
  });

  it("handles non-JSON error bodies", async () => {
    const { fn } = mockFetch(500, "Internal Server Error");
    const c = new WebSupportClient({ env: ENV, fetch: fn });
    await expect(c.get("/v1/user/self")).rejects.toThrow(/HTTP 500: Internal Server Error/);
  });

  it("returns null for empty 204 responses", async () => {
    const { fn } = mockFetch(204, null as unknown as string);
    const c = new WebSupportClient({ env: ENV, fetch: fn });
    expect(await c.get("/v1/user/self")).toBeNull();
  });

  it("wraps network failures", async () => {
    const fn = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    }) as unknown as typeof fetch;
    const c = new WebSupportClient({ env: ENV, fetch: fn });
    const err: any = await c.get("/v1/user/self").catch((e: any) => e);
    expect(err).toBeInstanceOf(WebSupportApiError);
    expect(err.status).toBe(0);
    expect(err.message).toContain("ECONNREFUSED");
  });
});

describe("query and path helpers", () => {
  it("serializes scalars, arrays and deepObject filters with literal brackets", () => {
    expect(buildQueryString({ page: 2, descending: true, skip: undefined, none: null })).toBe("page=2&descending=true");
    expect(buildQueryString({ filters: { name: "www", type: ["A", "TXT"], note: undefined } })).toBe(
      "filters[name]=www&filters[type][]=A&filters[type][]=TXT",
    );
    expect(buildQueryString({ q: "a b&c" })).toBe("q=a%20b%26c");
    expect(buildQueryString()).toBe("");
  });

  it("encodes path segments and rejects path traversal", () => {
    expect(pathSegment("example.sk")).toBe("example.sk");
    expect(pathSegment("a b")).toBe("a%20b");
    expect(pathSegment(42)).toBe("42");
    for (const bad of ["../x", "..", ".", "a/b", "a?b", "a#b", "a\\b", ""]) {
      expect(() => pathSegment(bad, "x")).toThrow(WebSupportConfigError);
    }
  });
});
