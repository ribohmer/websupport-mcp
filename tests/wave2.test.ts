import { describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { WebSupportClient } from "../src/client.js";
import { createServer } from "../src/server.js";
import { ALL_TOOLS, selectTools } from "../src/tools/registry.js";

const ENV = { WEBSUPPORT_API_KEY: "key", WEBSUPPORT_API_SECRET: "secret" };
const WRITE_ENV = { ...ENV, WEBSUPPORT_ALLOW_WRITE: "1" };
const ALL_ENV = { ...ENV, WEBSUPPORT_ALLOW_WRITE: "1", WEBSUPPORT_ALLOW_DESTRUCTIVE: "true" };

const READ_NAMES = ALL_TOOLS.filter((t) => t.risk === "read").map((t) => t.name).sort();
const WRITE_NAMES = ALL_TOOLS.filter((t) => t.risk === "write").map((t) => t.name).sort();
const DESTRUCTIVE_NAMES = ALL_TOOLS.filter((t) => t.risk === "destructive").map((t) => t.name).sort();

async function connect(client: WebSupportClient, env: Record<string, string | undefined>) {
  const { server } = createServer({ client, env });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  const mcp = new Client({ name: "test", version: "0.0.0" });
  await Promise.all([server.connect(st), mcp.connect(ct)]);
  return mcp;
}

function recordingClient(
  env: Record<string, string | undefined> = ENV,
  response: { status?: number; body?: string } = {},
) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    const status = response.status ?? 200;
    const body = response.body ?? (status === 204 ? "" : JSON.stringify({ ok: true }));
    return new Response(status === 204 ? null : body, { status });
  }) as unknown as typeof globalThis.fetch;
  return { client: new WebSupportClient({ env, fetch, now: () => 1700000000 }), calls };
}

describe("Wave 2 risk-tier gating", () => {
  it("registers only the 38 read tools by default", () => {
    expect(selectTools({ allowWrite: false, allowDestructive: false }).map((t) => t.name).sort()).toEqual(READ_NAMES);
    expect(READ_NAMES).toHaveLength(38);
  });

  it("adds write tools when WEBSUPPORT_ALLOW_WRITE=1", () => {
    const names = selectTools({ allowWrite: true, allowDestructive: false }).map((t) => t.name).sort();
    expect(names).toEqual([...READ_NAMES, ...WRITE_NAMES].sort());
    expect(WRITE_NAMES).toEqual([
      "websupport_database_create",
      "websupport_dns_record_create",
      "websupport_dns_record_update",
      "websupport_ftp_account_create",
      "websupport_ftp_account_update",
      "websupport_mailbox_create",
      "websupport_mailbox_update",
      "websupport_vps_snapshot_create",
    ]);
  });

  it("adds destructive tools only when both write and destructive flags are set", () => {
    expect(selectTools({ allowWrite: false, allowDestructive: true }).map((t) => t.name).sort()).toEqual(READ_NAMES);
    const names = selectTools({ allowWrite: true, allowDestructive: true }).map((t) => t.name).sort();
    expect(names).toEqual([...READ_NAMES, ...WRITE_NAMES, ...DESTRUCTIVE_NAMES].sort());
    expect(DESTRUCTIVE_NAMES).toEqual([
      "websupport_database_delete",
      "websupport_dns_record_delete",
      "websupport_ftp_account_delete",
      "websupport_mailbox_delete",
      "websupport_order_create",
      "websupport_vps_reboot",
      "websupport_vps_snapshot_delete",
      "websupport_vps_snapshot_restore",
    ]);
  });

  it("lists only read tools over MCP when write flags are unset", async () => {
    const mcp = await connect(new WebSupportClient({ env: ENV }), ENV);
    const { tools } = await mcp.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(READ_NAMES);
    for (const t of tools) expect(t.annotations?.readOnlyHint).toBe(true);
  });

  it("lists write tools over MCP when WEBSUPPORT_ALLOW_WRITE=1", async () => {
    const mcp = await connect(new WebSupportClient({ env: WRITE_ENV }), WRITE_ENV);
    const names = (await mcp.listTools()).tools.map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(WRITE_NAMES));
    expect(names).not.toEqual(expect.arrayContaining(DESTRUCTIVE_NAMES));
  });

  it("lists destructive tools over MCP when both flags are set", async () => {
    const mcp = await connect(new WebSupportClient({ env: ALL_ENV }), ALL_ENV);
    const { tools } = await mcp.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(ALL_TOOLS.map((t) => t.name).sort());
    for (const name of WRITE_NAMES) {
      const t = tools.find((x) => x.name === name)!;
      expect(t.annotations?.readOnlyHint).toBe(false);
      expect(t.annotations?.destructiveHint).toBe(false);
    }
    for (const name of DESTRUCTIVE_NAMES) {
      const t = tools.find((x) => x.name === name)!;
      expect(t.annotations?.readOnlyHint).toBe(false);
      expect(t.annotations?.destructiveHint).toBe(true);
    }
  });
});

describe("Wave 2 write tools (mocked fetch)", () => {
  const cases: {
    name: string;
    args: Record<string, unknown>;
    url: string;
    method: string;
    body?: unknown;
    status?: number;
    dateHeader: "Date" | "X-Date";
  }[] = [
    {
      name: "websupport_dns_record_create",
      args: { service: 12345, type: "A", name: "@", content: "1.2.3.4", ttl: 600 },
      url: "https://rest.websupport.sk/v2/service/12345/dns/record",
      method: "POST",
      body: { type: "A", name: "@", content: "1.2.3.4", ttl: 600 },
      status: 204,
      dateHeader: "X-Date",
    },
    {
      name: "websupport_dns_record_update",
      args: { service: 12345, record: 9, name: "www", content: "1.2.3.5", ttl: 300 },
      url: "https://rest.websupport.sk/v2/service/12345/dns/record/9",
      method: "PUT",
      body: { name: "www", content: "1.2.3.5", ttl: 300 },
      status: 204,
      dateHeader: "X-Date",
    },
    {
      name: "websupport_database_create",
      args: {
        hostingId: 300000,
        domain: "aaa.sk",
        dbName: "testdb",
        dbUser: "testdb",
        dbPassword: "testdb12",
        dbType: "mariadb105",
        defaultCollation: "utf8_general_ci",
        note: "test",
      },
      url: "https://rest.websupport.sk/v1/user/self/hosting/300000/db",
      method: "POST",
      body: {
        domain: "aaa.sk",
        dbName: "testdb",
        dbUser: "testdb",
        dbPassword: "testdb12",
        dbType: "mariadb105",
        defaultCollation: "utf8_general_ci",
        note: "test",
      },
      dateHeader: "Date",
    },
    {
      name: "websupport_ftp_account_create",
      args: { service: 77, login: "foo", password: "testpassword", dir: "/", ftpEnabled: true },
      url: "https://rest.websupport.sk/v2/service/77/ftp-account",
      method: "POST",
      body: { login: "foo", password: "testpassword", dir: "/", ftpEnabled: true },
      status: 204,
      dateHeader: "X-Date",
    },
    {
      name: "websupport_ftp_account_update",
      args: { service: 77, ftpAccount: 3, password: "newpassword", note: "rotated" },
      url: "https://rest.websupport.sk/v2/service/77/ftp-account/3",
      method: "PUT",
      body: { password: "newpassword", note: "rotated" },
      status: 204,
      dateHeader: "X-Date",
    },
    {
      name: "websupport_vps_snapshot_create",
      args: { vpsId: "katalyzer", description: "my description" },
      url: "https://rest.websupport.sk/v1/user/self/vps/katalyzer/snapshot",
      method: "POST",
      body: { description: "my description" },
      dateHeader: "Date",
    },
    {
      name: "websupport_mailbox_create",
      args: {
        hostingId: 300000,
        domainId: 12345,
        email: "foonew",
        password: "testpassword",
        ipCheck: true,
        ips: ["1.2.3.4", "8.8.8.8"],
        countryCheck: true,
        countries: ["SK", "CZ", "HU"],
        note: "test",
      },
      url: "https://rest.websupport.sk/v1/user/self/hosting/300000/domain/12345/mailbox",
      method: "POST",
      body: {
        email: "foonew",
        password: "testpassword",
        ipCheck: true,
        ips: ["1.2.3.4", "8.8.8.8"],
        countryCheck: true,
        countries: ["SK", "CZ", "HU"],
        note: "test",
      },
      dateHeader: "Date",
    },
    {
      name: "websupport_mailbox_update",
      args: {
        hostingId: 300000,
        domainId: 12345,
        mailboxId: 1234,
        password: "changedpassword",
        ipCheck: false,
        countryCheck: true,
        countries: ["SK"],
        note: "test update",
      },
      url: "https://rest.websupport.sk/v1/user/self/hosting/300000/domain/12345/mailbox/1234",
      method: "POST",
      body: {
        password: "changedpassword",
        ipCheck: false,
        countryCheck: true,
        countries: ["SK"],
        note: "test update",
      },
      dateHeader: "Date",
    },
  ];

  it.each(cases)("$name sends $method $url", async ({ name, args, url, method, body, status, dateHeader }) => {
    const { client, calls } = recordingClient(WRITE_ENV, { status: status ?? 200 });
    const mcp = await connect(client, WRITE_ENV);
    const res = await mcp.callTool({ name, arguments: args });
    expect(res.isError).toBeFalsy();
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe(url);
    expect(calls[0]!.init.method).toBe(method);
    const headers = calls[0]!.init.headers as Record<string, string>;
    expect(headers.Authorization).toMatch(/^Basic /);
    expect(headers[dateHeader]).toBe("20231114T221320Z");
    expect(headers[dateHeader === "Date" ? "X-Date" : "Date"]).toBeUndefined();
    if (body !== undefined) {
      expect(headers["Content-Type"]).toBe("application/json");
      expect(JSON.parse(String(calls[0]!.init.body))).toEqual(body);
    }
  });
});

describe("Wave 2 destructive confirmation gate", () => {
  const destructiveCalls: { name: string; args: Record<string, unknown> }[] = [
    { name: "websupport_dns_record_delete", args: { service: 12345, record: 9 } },
    { name: "websupport_database_delete", args: { hostingId: 1, databaseId: 239365 } },
    { name: "websupport_ftp_account_delete", args: { service: 77, ftpAccount: 3 } },
    { name: "websupport_mailbox_delete", args: { hostingId: 300000, domainId: 12345, mailboxId: 1234 } },
    { name: "websupport_vps_reboot", args: { vpsId: 1 } },
    { name: "websupport_vps_snapshot_restore", args: { vpsId: 1, snapshotName: "vps.snapshot.1" } },
    { name: "websupport_vps_snapshot_delete", args: { vpsId: 1, snapshotName: "vps.snapshot.1" } },
    {
      name: "websupport_order_create",
      args: { services: [{ type: "domain", domain: "example.sk" }], dryRun: false },
    },
  ];

  it.each(destructiveCalls)("$name refuses confirm missing/false without calling fetch", async ({ name, args }) => {
    const { client, calls } = recordingClient(ALL_ENV);
    const mcp = await connect(client, ALL_ENV);

    const missing = await mcp.callTool({ name, arguments: args });
    expect(missing.isError).toBe(true);
    expect(calls).toHaveLength(0);

    const denied = await mcp.callTool({ name, arguments: { ...args, confirm: false } });
    expect(denied.isError).toBe(true);
    expect((denied.content as { text: string }[])[0]!.text).toMatch(/confirm: true/);
    expect(calls).toHaveLength(0);
  });

  it("executes destructive tools only after confirm: true", async () => {
    const { client, calls } = recordingClient(ALL_ENV, { status: 204 });
    const mcp = await connect(client, ALL_ENV);
    const res = await mcp.callTool({
      name: "websupport_dns_record_delete",
      arguments: { service: 12345, record: 9, confirm: true },
    });
    expect(res.isError).toBeFalsy();
    expect(calls).toHaveLength(1);
    expect(calls[0]!.init.method).toBe("DELETE");
    expect(calls[0]!.url).toBe("https://rest.websupport.sk/v2/service/12345/dns/record/9");
  });

  it("sends documented methods and paths for remaining destructive tools", async () => {
    const { client, calls } = recordingClient(ALL_ENV, { status: 200, body: JSON.stringify({ ok: true }) });
    const mcp = await connect(client, ALL_ENV);

    await mcp.callTool({ name: "websupport_database_delete", arguments: { hostingId: 1, databaseId: 9, confirm: true } });
    await mcp.callTool({ name: "websupport_ftp_account_delete", arguments: { service: 77, ftpAccount: 3, confirm: true } });
    await mcp.callTool({
      name: "websupport_mailbox_delete",
      arguments: { hostingId: 300000, domainId: 12345, mailboxId: 1234, confirm: true },
    });
    await mcp.callTool({ name: "websupport_vps_reboot", arguments: { vpsId: "katalyzer", confirm: true } });
    await mcp.callTool({
      name: "websupport_vps_snapshot_restore",
      arguments: { vpsId: 1, snapshotName: "vps.snapshot.1", confirm: true },
    });
    await mcp.callTool({
      name: "websupport_vps_snapshot_delete",
      arguments: { vpsId: 1, snapshotName: "vps.snapshot.1", confirm: true },
    });

    expect(calls.map((c) => [c.init.method, c.url])).toEqual([
      ["DELETE", "https://rest.websupport.sk/v1/user/self/hosting/1/db/9"],
      ["DELETE", "https://rest.websupport.sk/v2/service/77/ftp-account/3"],
      ["DELETE", "https://rest.websupport.sk/v1/user/self/hosting/300000/domain/12345/mailbox/1234"],
      ["PUT", "https://rest.websupport.sk/v1/user/self/vps/katalyzer/reboot"],
      ["POST", "https://rest.websupport.sk/v1/user/self/vps/1/snapshot/vps.snapshot.1"],
      ["DELETE", "https://rest.websupport.sk/v1/user/self/vps/1/snapshot/vps.snapshot.1"],
    ]);
  });
});

describe("websupport_order_create dry-run safety", () => {
  it("defaults to dryRun=1 and does not require confirm", async () => {
    const { client, calls } = recordingClient(ALL_ENV);
    const mcp = await connect(client, ALL_ENV);
    const res = await mcp.callTool({
      name: "websupport_order_create",
      arguments: { services: [{ type: "domain", domain: "testingdomain.sk" }], note: "quote" },
    });
    expect(res.isError).toBeFalsy();
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe("https://rest.websupport.sk/v1/user/self/order?dryRun=1");
    expect(calls[0]!.init.method).toBe("POST");
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({
      services: [{ type: "domain", domain: "testingdomain.sk" }],
      note: "quote",
    });
    const headers = calls[0]!.init.headers as Record<string, string>;
    expect(headers.Date).toBe("20231114T221320Z");
    expect(headers["Content-Type"]).toBe("application/json");
  });

  it("refuses dryRun: false without confirm: true and does not call fetch", async () => {
    const { client, calls } = recordingClient(ALL_ENV);
    const mcp = await connect(client, ALL_ENV);
    const res = await mcp.callTool({
      name: "websupport_order_create",
      arguments: { services: [{ type: "domain", domain: "testingdomain.sk" }], dryRun: false },
    });
    expect(res.isError).toBe(true);
    expect((res.content as { text: string }[])[0]!.text).toMatch(/confirm: true/);
    expect(calls).toHaveLength(0);
  });

  it("places a real order only with dryRun: false and confirm: true", async () => {
    const { client, calls } = recordingClient(ALL_ENV, { status: 201, body: JSON.stringify({ status: "success" }) });
    const mcp = await connect(client, ALL_ENV);
    const res = await mcp.callTool({
      name: "websupport_order_create",
      arguments: {
        services: [{ type: "domain", domain: "testingdomain.sk" }],
        dryRun: false,
        confirm: true,
      },
    });
    expect(res.isError).toBeFalsy();
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe("https://rest.websupport.sk/v1/user/self/order");
    expect(calls[0]!.init.method).toBe("POST");
  });
});
