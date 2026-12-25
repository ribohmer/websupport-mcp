import { describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { WebSupportClient } from "../src/client.js";
import { createServer } from "../src/server.js";
import { formatInvoicePdfResult } from "../src/tools/account.js";
import { ALL_TOOLS, selectTools } from "../src/tools/registry.js";

const ENV = { WEBSUPPORT_API_KEY: "key", WEBSUPPORT_API_SECRET: "secret" };
const WRITE_ENV = { ...ENV, WEBSUPPORT_ALLOW_WRITE: "1" };
const ALL_ENV = { ...ENV, WEBSUPPORT_ALLOW_WRITE: "1", WEBSUPPORT_ALLOW_DESTRUCTIVE: "true" };
const PDF_B64 = Buffer.from("%PDF-1.4\n").toString("base64");

async function connect(client: WebSupportClient, env: Record<string, string | undefined> = ENV) {
  const { server } = createServer({ client, env });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  const mcp = new Client({ name: "test", version: "0.0.0" });
  await Promise.all([server.connect(st), mcp.connect(ct)]);
  return mcp;
}

function recordingClient(env: Record<string, string | undefined> = ENV, response: unknown = { ok: true }) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return new Response(JSON.stringify(response), { status: 200 });
  }) as unknown as typeof globalThis.fetch;
  return { client: new WebSupportClient({ env, fetch, now: () => 1700000000 }), calls };
}

describe("invoice PDF embedded resource", () => {
  it("formats a short summary and an application/pdf blob resource", () => {
    const result = formatInvoicePdfResult({ id: "25000", pdf: PDF_B64 }, { invoiceId: 25000 });
    expect(result.content).toHaveLength(2);
    expect(result.content[0]).toEqual({
      type: "text",
      text: "Invoice 25000 PDF (9 bytes). The file is attached as an embedded application/pdf resource.",
    });
    expect(result.content[1]).toEqual({
      type: "resource",
      resource: {
        uri: "websupport://invoice/25000.pdf",
        mimeType: "application/pdf",
        blob: PDF_B64,
      },
    });
    expect((result.content[0] as { text: string }).text).not.toContain(PDF_B64);
  });

  it("returns the embedded resource from the MCP tool without putting base64 in the text block", async () => {
    const { client, calls } = recordingClient(ENV, { id: "25000", pdf: PDF_B64 });
    const mcp = await connect(client);
    const res = await mcp.callTool({ name: "websupport_invoice_pdf", arguments: { invoiceId: 25000 } });
    expect(res.isError).toBeFalsy();
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe("https://rest.websupport.sk/v1/user/self/invoice/25000/pdf");
    const content = res.content as Array<{ type: string; text?: string; resource?: { blob?: string } }>;
    expect(content[0]?.text).toMatch(/Invoice 25000 PDF \(9 bytes\)/);
    expect(content[0]?.text).not.toContain(PDF_B64);
    expect(content[1]?.type).toBe("resource");
    expect(content[1]?.resource?.blob).toBe(PDF_B64);
  });

  it("fails clearly when the API payload has no pdf field", async () => {
    const { client } = recordingClient(ENV, { id: "25000" });
    const mcp = await connect(client);
    const res = await mcp.callTool({ name: "websupport_invoice_pdf", arguments: { invoiceId: 25000 } });
    expect(res.isError).toBe(true);
    expect((res.content as { text: string }[])[0]!.text).toMatch(/base64 `pdf` field/);
  });
});

describe("mailbox tool gating", () => {
  it("keeps mailbox writes and deletes unregistered unless the matching flags are set", async () => {
    const readOnly = await connect(new WebSupportClient({ env: ENV }), ENV);
    const readNames = (await readOnly.listTools()).tools.map((t) => t.name);
    expect(readNames).toEqual(expect.arrayContaining(["websupport_mailboxes_list", "websupport_mailbox_get"]));
    expect(readNames).not.toContain("websupport_mailbox_create");
    expect(readNames).not.toContain("websupport_mailbox_delete");

    const write = await connect(new WebSupportClient({ env: WRITE_ENV }), WRITE_ENV);
    const writeNames = (await write.listTools()).tools.map((t) => t.name);
    expect(writeNames).toEqual(expect.arrayContaining(["websupport_mailbox_create", "websupport_mailbox_update"]));
    expect(writeNames).not.toContain("websupport_mailbox_delete");

    const all = await connect(new WebSupportClient({ env: ALL_ENV }), ALL_ENV);
    expect((await all.listTools()).tools.map((t) => t.name)).toContain("websupport_mailbox_delete");
  });

  it("does not register mailbox delete when only destructive is set", () => {
    const names = selectTools({ allowWrite: false, allowDestructive: true }).map((t) => t.name);
    expect(names).not.toContain("websupport_mailbox_delete");
    expect(ALL_TOOLS.find((t) => t.name === "websupport_mailbox_update")?.endpoint).toBe(
      "POST /v1/user/:id/hosting/:id/domain/:id/mailbox/:id",
    );
  });
});
