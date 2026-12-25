import { describe, expect, it } from "vitest";
import {
  canonicalRequest,
  dateHeaderNameFor,
  formatDateHeader,
  hmacSha1Hex,
  pathForSignature,
  signRequest,
} from "../src/auth.js";

// Sample credentials printed in the official docs (public examples, not real keys).
const DOC_KEY = "ak48l3h7-ak5d-qn4t-p8gc-b6fs8c3l";
const DOC_SECRET = "ajvkeo3y82ndsu2smvxy3o36496dcascksldncsq";
const DOC_TS = 1548240417; // timestamp used in the docs' canonical-request example

describe("canonical request", () => {
  it("has the form '{METHOD} {path} {timestamp}'", () => {
    expect(canonicalRequest("GET", "/v1/user/self", DOC_TS)).toBe("GET /v1/user/self 1548240417");
  });

  it("uppercases the HTTP method", () => {
    expect(canonicalRequest("post", "/v1/order/sk/validate/domain", DOC_TS)).toBe(
      "POST /v1/order/sk/validate/domain 1548240417",
    );
  });

  it("excludes the query string from the signed path", () => {
    expect(canonicalRequest("GET", "/v1/some/url?attributes=123&some=aaa", DOC_TS)).toBe("GET /v1/some/url 1548240417");
    expect(pathForSignature("/v2/service/x/dns/record?page=2&filters[type][]=A")).toBe("/v2/service/x/dns/record");
    expect(pathForSignature("/v1/user/self")).toBe("/v1/user/self");
  });

  it("rejects non-integer or non-positive timestamps", () => {
    expect(() => canonicalRequest("GET", "/v1/user", 1.5)).toThrow(RangeError);
    expect(() => canonicalRequest("GET", "/v1/user", 0)).toThrow(RangeError);
  });
});

describe("HMAC-SHA1 signature", () => {
  // The docs contain no published signature output, so these are known-answer vectors
  // computed independently (node:crypto) from the docs' sample secret.
  it("matches the known-answer vector for GET /v1/user/self", () => {
    expect(hmacSha1Hex(DOC_SECRET, "GET /v1/user/self 1548240417")).toBe("2a4fa1ba08073c56201f6052d476151947338bde");
  });

  it("differs when the query string is part of the signed string", () => {
    expect(hmacSha1Hex(DOC_SECRET, "GET /v1/some/url 1548240417")).toBe("554f1282746d3dc516d6252526bd89afa6e8e30d");
    expect(hmacSha1Hex(DOC_SECRET, "GET /v1/some/url?attributes=123&some=aaa 1548240417")).toBe(
      "0e0bda8fc27b08affeeb452fd277c475ce8094dc",
    );
  });

  it("produces a 40-char lowercase hex digest", () => {
    expect(hmacSha1Hex(DOC_SECRET, "x")).toMatch(/^[0-9a-f]{40}$/);
  });
});

describe("Date header", () => {
  it("uses ISO 8601 basic format in UTC (YYYYMMDDTHHMMSSZ)", () => {
    expect(formatDateHeader(DOC_TS)).toBe("20190123T104657Z");
    expect(formatDateHeader(0 + 1)).toBe("19700101T000001Z");
    expect(formatDateHeader(1700000000)).toBe("20231114T221320Z");
  });

  it("names the header Date for v1 and X-Date for v2", () => {
    expect(dateHeaderNameFor("v1")).toBe("Date");
    expect(dateHeaderNameFor("v2")).toBe("X-Date");
  });
});

describe("signRequest", () => {
  it("builds Basic auth from apiKey:signature and the v1 Date header", () => {
    const s = signRequest({
      method: "GET",
      path: "/v1/user/self",
      unixSeconds: DOC_TS,
      apiKey: DOC_KEY,
      secret: DOC_SECRET,
      version: "v1",
    });
    expect(s.signature).toBe("2a4fa1ba08073c56201f6052d476151947338bde");
    expect(Buffer.from(s.authorization.replace("Basic ", ""), "base64").toString("utf8")).toBe(
      `${DOC_KEY}:2a4fa1ba08073c56201f6052d476151947338bde`,
    );
    expect(s.dateHeaderName).toBe("Date");
    expect(s.dateHeaderValue).toBe("20190123T104657Z");
  });

  it("signs different methods and v2 paths, and uses X-Date for v2", () => {
    const del = signRequest({
      method: "DELETE",
      path: "/v2/service/example.sk/dns/record/12",
      unixSeconds: 1700000000,
      apiKey: DOC_KEY,
      secret: DOC_SECRET,
      version: "v2",
    });
    expect(del.canonicalString).toBe("DELETE /v2/service/example.sk/dns/record/12 1700000000");
    expect(del.signature).toBe("922ee4ca7c5e7a3e659aa33ec51e1729a5e9c499");
    expect(del.dateHeaderName).toBe("X-Date");

    const post = signRequest({
      method: "POST",
      path: "/v1/order/sk/validate/domain",
      unixSeconds: DOC_TS,
      apiKey: DOC_KEY,
      secret: DOC_SECRET,
      version: "v1",
    });
    expect(post.signature).toBe("70958873c7e0d9004fea723195b5b2df38de6d5a");
  });

  it("gives the same signature whether or not the path carries a query string", () => {
    const base = { method: "GET", unixSeconds: 1700000000, apiKey: DOC_KEY, secret: DOC_SECRET, version: "v2" as const };
    const a = signRequest({ ...base, path: "/v2/service/example.sk/dns/record" });
    const b = signRequest({ ...base, path: "/v2/service/example.sk/dns/record?page=1&rowsPerPage=50" });
    expect(a.signature).toBe("3a9383b763d24c0b8449a09872dd2f83f611e6f9");
    expect(b.signature).toBe(a.signature);
  });
});
