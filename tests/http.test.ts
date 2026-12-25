import { describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { hmacSha1Hex } from "../src/auth.js";
import { startHttpServer, type HttpServerHandle } from "../src/http.js";

const API_KEY = "ak48l3h7-ak5d-qn4t-p8gc-b6fs8c3l";
const API_SECRET = "ajvkeo3y82ndsu2smvxy3o36496dcascksldncsq";
const TS = 1700000000;

type RecordedCall = { url: string; init: RequestInit };

function mockWebSupportFetch(response: unknown = { ok: true }) {
  const calls: RecordedCall[] = [];
  const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return new Response(JSON.stringify(response), { status: 200, headers: { "Content-Type": "application/json" } });
  }) as unknown as typeof fetch;
  return { fetchImpl, calls };
}

async function withServer(
  fetchImpl: typeof fetch,
  fn: (handle: HttpServerHandle) => Promise<void>,
): Promise<void> {
  const handle = await startHttpServer({
    host: "127.0.0.1",
    port: 0,
    fetch: fetchImpl,
    now: () => TS,
    processEnv: { NODE_ENV: "test" },
  });
  try {
    await fn(handle);
  } finally {
    await handle.close();
  }
}

async function connectMcp(port: number, headers: Record<string, string> = {}) {
  const client = new Client({ name: "http-test", version: "0.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`), {
    requestInit: { headers },
  });
  await client.connect(transport);
  return { client, transport };
}

describe("HTTP transport", () => {
  it("GET /health returns 200 with service metadata", async () => {
    const { fetchImpl } = mockWebSupportFetch();
    await withServer(fetchImpl, async (handle) => {
      const res = await fetch(`http://127.0.0.1:${handle.port}/health`);
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ status: "ok", service: "websupport-mcp", version: "0.1.0" });
    });
  });

  it("returns 405 for GET and DELETE on /mcp", async () => {
    const { fetchImpl } = mockWebSupportFetch();
    await withServer(fetchImpl, async (handle) => {
      const get = await fetch(`http://127.0.0.1:${handle.port}/mcp`, { headers: { Accept: "text/event-stream" } });
      expect(get.status).toBe(405);
      const del = await fetch(`http://127.0.0.1:${handle.port}/mcp`, { method: "DELETE" });
      expect(del.status).toBe(405);
    });
  });

  it("initialize and tools/list return 38 read-only tools by default, even without credentials", async () => {
    const { fetchImpl, calls } = mockWebSupportFetch();
    await withServer(fetchImpl, async (handle) => {
      const { client, transport } = await connectMcp(handle.port);
      try {
        const { tools } = await client.listTools();
        expect(tools).toHaveLength(38);
        for (const tool of tools) {
          expect(tool.annotations?.readOnlyHint).toBe(true);
        }
        expect(calls).toHaveLength(0);
      } finally {
        await transport.close();
        await client.close();
      }
    });
  });

  it("lists 46 tools when X-WebSupport-Allow-Write is 1", async () => {
    const { fetchImpl } = mockWebSupportFetch();
    await withServer(fetchImpl, async (handle) => {
      const { client, transport } = await connectMcp(handle.port, { "X-WebSupport-Allow-Write": "1" });
      try {
        const { tools } = await client.listTools();
        expect(tools).toHaveLength(46);
        expect(tools.map((t) => t.name)).toEqual(expect.arrayContaining(["websupport_mailbox_create", "websupport_mailbox_update"]));
        expect(tools.map((t) => t.name)).not.toContain("websupport_mailbox_delete");
      } finally {
        await transport.close();
        await client.close();
      }
    });
  });

  it("lists 54 tools when write and destructive headers are both enabled", async () => {
    const { fetchImpl } = mockWebSupportFetch();
    await withServer(fetchImpl, async (handle) => {
      const { client, transport } = await connectMcp(handle.port, {
        "X-WebSupport-Allow-Write": "true",
        "X-WebSupport-Allow-Destructive": "1",
      });
      try {
        const { tools } = await client.listTools();
        expect(tools).toHaveLength(54);
        expect(tools.map((t) => t.name)).toEqual(expect.arrayContaining(["websupport_mailbox_delete"]));
      } finally {
        await transport.close();
        await client.close();
      }
    });
  });

  it("passes per-request API key and secret to the mocked WebSupport API with a valid HMAC-SHA1 signature", async () => {
    const { fetchImpl, calls } = mockWebSupportFetch({ verified: true });
    await withServer(fetchImpl, async (handle) => {
      const { client, transport } = await connectMcp(handle.port, {
        "X-WebSupport-API-Key": API_KEY,
        "X-WebSupport-API-Secret": API_SECRET,
        "X-WebSupport-API-Base-Url": "https://evil.example",
      });
      try {
        const result = await client.callTool({ name: "websupport_auth_check", arguments: {} });
        expect(result.isError).toBeFalsy();
        expect(calls).toHaveLength(1);
        expect(calls[0]!.url).toBe("https://rest.websupport.sk/v2/check");
        const headers = calls[0]!.init.headers as Record<string, string>;
        expect(headers["X-Date"]).toBe("20231114T221320Z");
        const decoded = Buffer.from(headers.Authorization!.replace("Basic ", ""), "base64").toString("utf8");
        const [user, signature] = decoded.split(":");
        expect(user).toBe(API_KEY);
        expect(signature).toBe(hmacSha1Hex(API_SECRET, `GET /v2/check ${TS}`));
        expect(JSON.stringify(result)).not.toContain(API_SECRET);
      } finally {
        await transport.close();
        await client.close();
      }
    });
  });

  it("returns a clear error when credentials are missing and does not leak secrets", async () => {
    const { fetchImpl, calls } = mockWebSupportFetch();
    await withServer(fetchImpl, async (handle) => {
      const { client, transport } = await connectMcp(handle.port, {
        "X-WebSupport-API-Secret": API_SECRET,
      });
      try {
        const result = await client.callTool({ name: "websupport_user_get", arguments: {} });
        expect(result.isError).toBe(true);
        const text = (result.content as { text: string }[])[0]!.text;
        expect(text).toMatch(/Missing WebSupport credentials/);
        expect(text).toMatch(/X-WebSupport-API-Key/);
        expect(text).not.toContain(API_SECRET);
        expect(calls).toHaveLength(0);
      } finally {
        await transport.close();
        await client.close();
      }
    });
  });

  it("does not use process environment credentials for HTTP requests", async () => {
    const { fetchImpl, calls } = mockWebSupportFetch();
    const previousKey = process.env.WEBSUPPORT_API_KEY;
    const previousSecret = process.env.WEBSUPPORT_API_SECRET;
    process.env.WEBSUPPORT_API_KEY = "env-key-should-not-be-used";
    process.env.WEBSUPPORT_API_SECRET = "env-secret-should-not-be-used";
    try {
      await withServer(fetchImpl, async (handle) => {
        const { client, transport } = await connectMcp(handle.port);
        try {
          const result = await client.callTool({ name: "websupport_user_get", arguments: {} });
          expect(result.isError).toBe(true);
          expect((result.content as { text: string }[])[0]!.text).toMatch(/Missing WebSupport credentials/);
          expect(calls).toHaveLength(0);
        } finally {
          await transport.close();
          await client.close();
        }
      });
    } finally {
      if (previousKey === undefined) delete process.env.WEBSUPPORT_API_KEY;
      else process.env.WEBSUPPORT_API_KEY = previousKey;
      if (previousSecret === undefined) delete process.env.WEBSUPPORT_API_SECRET;
      else process.env.WEBSUPPORT_API_SECRET = previousSecret;
    }
  });

  it("returns invoice PDF as an embedded resource over HTTP", async () => {
    const pdf = Buffer.from("%PDF-1.4\n").toString("base64");
    const { fetchImpl, calls } = mockWebSupportFetch({ id: "25000", pdf });
    await withServer(fetchImpl, async (handle) => {
      const { client, transport } = await connectMcp(handle.port, {
        "X-WebSupport-API-Key": API_KEY,
        "X-WebSupport-API-Secret": API_SECRET,
      });
      try {
        const result = await client.callTool({ name: "websupport_invoice_pdf", arguments: { invoiceId: 25000 } });
        expect(result.isError).toBeFalsy();
        expect(calls[0]!.url).toBe("https://rest.websupport.sk/v1/user/self/invoice/25000/pdf");
        const content = result.content as Array<{ type: string; text?: string; resource?: { uri: string; mimeType?: string; blob?: string } }>;
        expect(content[0]?.type).toBe("text");
        expect(content[0]?.text).toMatch(/Invoice 25000 PDF \(9 bytes\)/);
        expect(content[0]?.text).not.toContain(pdf);
        expect(content[1]).toMatchObject({
          type: "resource",
          resource: {
            uri: "websupport://invoice/25000.pdf",
            mimeType: "application/pdf",
            blob: pdf,
          },
        });
      } finally {
        await transport.close();
        await client.close();
      }
    });
  });

  it("refuses mailbox delete over HTTP unless confirm is true", async () => {
    const { fetchImpl, calls } = mockWebSupportFetch({ status: "success" });
    await withServer(fetchImpl, async (handle) => {
      const { client, transport } = await connectMcp(handle.port, {
        "X-WebSupport-API-Key": API_KEY,
        "X-WebSupport-API-Secret": API_SECRET,
        "X-WebSupport-Allow-Write": "1",
        "X-WebSupport-Allow-Destructive": "1",
      });
      try {
        const denied = await client.callTool({
          name: "websupport_mailbox_delete",
          arguments: { hostingId: 300000, domainId: 12345, mailboxId: 1234 },
        });
        expect(denied.isError).toBe(true);
        expect(calls).toHaveLength(0);

        const allowed = await client.callTool({
          name: "websupport_mailbox_delete",
          arguments: { hostingId: 300000, domainId: 12345, mailboxId: 1234, confirm: true },
        });
        expect(allowed.isError).toBeFalsy();
        expect(calls).toHaveLength(1);
        expect(calls[0]!.init.method).toBe("DELETE");
        expect(calls[0]!.url).toBe("https://rest.websupport.sk/v1/user/self/hosting/300000/domain/12345/mailbox/1234");
      } finally {
        await transport.close();
        await client.close();
      }
    });
  });

  it("rejects oversized POST bodies", async () => {
    const { fetchImpl } = mockWebSupportFetch();
    await withServer(fetchImpl, async (handle) => {
      const body = "x".repeat(1_048_577);
      const res = await fetch(`http://127.0.0.1:${handle.port}/mcp`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
        },
        body,
      });
      expect(res.status).toBe(413);
    });
  });
});
