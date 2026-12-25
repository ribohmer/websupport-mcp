import { describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { WebSupportClient } from "../src/client.js";
import { createServer } from "../src/server.js";
import { ALL_TOOLS, isToolAllowed, policyFromEnv, selectTools } from "../src/tools/registry.js";

const ENV = { WEBSUPPORT_API_KEY: "key", WEBSUPPORT_API_SECRET: "secret" };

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

const EXPECTED_ENDPOINTS: Record<string, string> = {
  websupport_auth_check: "GET /v2/check",
  websupport_user_get: "GET /v1/user/:id",
  websupport_billing_profiles_list: "GET /v1/user/:id/billing",
  websupport_services_list: "GET /v1/user/:id/service",
  websupport_service_get: "GET /v1/user/:id/service/:serviceId",
  websupport_invoices_list: "GET /v1/user/:userId/invoice",
  websupport_invoice_get: "GET /v1/user/:userId/invoice/:id",
  websupport_invoice_get_by_order: "GET /v1/user/:userId/invoice/by-order/:orderId",
  websupport_invoice_pdf: "GET /v1/user/:userId/invoice/:id/pdf",
  websupport_domain_check: "POST /v1/order/:market/validate/domain",
  websupport_order_services_list: "GET /v1/order/:market",
  websupport_zones_list: "GET /v1/user/:id/zone",
  websupport_zone_get: "GET /v1/user/:id/zone/:domain_name",
  websupport_dns_zone_get: "GET /v2/service/{service}/dns/zone",
  websupport_dns_records_list: "GET /v2/service/{service}/dns/record",
  websupport_hostings_list: "GET /v1/user/:id/hosting",
  websupport_hosting_get: "GET /v1/user/:id/hosting/:id-or-uuid",
  websupport_vhosts_list: "GET /v1/user/:id/hosting/:id/vhost",
  websupport_vhost_get: "GET /v1/user/:id/hosting/:id/vhost/:id",
  websupport_hosting_size_stats: "GET /v1/user/:id/hosting/:id/size-stats",
  websupport_hosting_domain_stats: "GET /v1/user/:id/hosting/:id/domain-stats",
  websupport_hosting_ftp_stats: "GET /v1/user/:id/hosting/:id/ftp-stats",
  websupport_ftp_accounts_list: "GET /v2/service/{service}/ftp-account",
  websupport_ftp_account_get: "GET /v2/service/{service}/ftp-account/{ftpAccount}",
  websupport_databases_list: "GET /v1/user/:id/hosting/:id/db",
  websupport_database_get: "GET /v1/user/:id/hosting/:id/db/:id",
  websupport_database_users_list: "GET /v1/user/:id/hosting/:id/dbusers",
  websupport_database_size_stats: "GET /v1/user/:id/hosting/:id/db/:id/size-stats",
  websupport_database_cpu_stats: "GET /v1/user/:id/hosting/:id/db/:id/cpu-stats",
  websupport_mailboxes_list: "GET /v1/user/:id/hosting/:id/mailbox",
  websupport_mailbox_get: "GET /v1/user/:id/hosting/:id/mailbox/:id",
  websupport_mail_size_stats: "GET /v1/user/:id/hosting/:id/mail/size-stats",
  websupport_mail_domain_size_stats: "GET /v1/user/:id/hosting/:id/mail/:domain/size-stats",
  websupport_vps_list: "GET /v1/user/:id/vps",
  websupport_vps_get: "GET /v1/user/:id/vps/:id-or-name",
  websupport_vps_snapshots_list: "GET /v1/user/:id/vps/:id-or-name/snapshot",
  websupport_vps_cpu_stats: "GET /v1/user/:id/vps/:id-or-name/cpu-stats",
  websupport_vps_traffic_stats: "GET /v1/user/:id/vps/:id-or-name/traffic-stats",
};

const WAVE2_ENDPOINTS: Record<string, string> = {
  websupport_order_create: "POST /v1/user/:id/order",
  websupport_dns_record_create: "POST /v2/service/{service}/dns/record",
  websupport_dns_record_update: "PUT /v2/service/{service}/dns/record/{record}",
  websupport_dns_record_delete: "DELETE /v2/service/{service}/dns/record/{record}",
  websupport_database_create: "POST /v1/user/:id/hosting/:id/db",
  websupport_database_delete: "DELETE /v1/user/:id/hosting/:id/db/:id",
  websupport_ftp_account_create: "POST /v2/service/{service}/ftp-account",
  websupport_ftp_account_update: "PUT /v2/service/{service}/ftp-account/{ftpAccount}",
  websupport_ftp_account_delete: "DELETE /v2/service/{service}/ftp-account/{ftpAccount}",
  websupport_mailbox_create: "POST /v1/user/:id/hosting/:id/domain/:id/mailbox",
  websupport_mailbox_update: "POST /v1/user/:id/hosting/:id/domain/:id/mailbox/:id",
  websupport_mailbox_delete: "DELETE /v1/user/:id/hosting/:id/domain/:id/mailbox/:id",
  websupport_vps_reboot: "PUT /v1/user/:id/vps/:id-or-name/reboot",
  websupport_vps_snapshot_create: "POST /v1/user/:id/vps/:id-or-name/snapshot",
  websupport_vps_snapshot_restore: "POST /v1/user/:id/vps/:id-or-name/snapshot/:snapshot-name",
  websupport_vps_snapshot_delete: "DELETE /v1/user/:id/vps/:id-or-name/snapshot/:snapshot-name",
};

describe("tool registry", () => {
  it("contains exactly the expected Wave 1 and Wave 2 tools mapped to documented endpoints", () => {
    const actual = Object.fromEntries(ALL_TOOLS.map((t) => [t.name, t.endpoint]));
    expect(actual).toEqual({ ...EXPECTED_ENDPOINTS, ...WAVE2_ENDPOINTS });
  });

  it("marks every Wave 1 tool as read tier with read-only annotations", () => {
    const readTools = ALL_TOOLS.filter((t) => t.risk === "read");
    expect(readTools).toHaveLength(38);
    for (const t of readTools) {
      expect(t.annotations.readOnlyHint).toBe(true);
      expect(t.annotations.destructiveHint).toBe(false);
      expect(t.annotations.idempotentHint).toBe(true);
    }
  });

  it("gates write and destructive tiers behind policy flags", () => {
    expect(policyFromEnv({})).toEqual({ allowWrite: false, allowDestructive: false });
    expect(policyFromEnv({ WEBSUPPORT_ALLOW_WRITE: "1", WEBSUPPORT_ALLOW_DESTRUCTIVE: "true" })).toEqual({
      allowWrite: true,
      allowDestructive: true,
    });
    expect(isToolAllowed({ risk: "write" }, { allowWrite: false, allowDestructive: true })).toBe(false);
    expect(isToolAllowed({ risk: "write" }, { allowWrite: true, allowDestructive: false })).toBe(true);
    expect(isToolAllowed({ risk: "destructive" }, { allowWrite: true, allowDestructive: false })).toBe(false);
    expect(isToolAllowed({ risk: "destructive" }, { allowWrite: true, allowDestructive: true })).toBe(true);
    expect(selectTools({ allowWrite: true, allowDestructive: true })).toHaveLength(ALL_TOOLS.length);
  });

  it("rejects duplicate tool names", () => {
    expect(() => selectTools({ allowWrite: false, allowDestructive: false }, [ALL_TOOLS[0]!, ALL_TOOLS[0]!])).toThrow(
      /Duplicate/,
    );
  });
});

describe("MCP server", () => {
  it("lists all tools with valid schemas and read-only annotations, even without credentials", async () => {
    const mcp = await connect(new WebSupportClient({ env: {} }), {});
    const { tools } = await mcp.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(Object.keys(EXPECTED_ENDPOINTS).sort());
    for (const t of tools) {
      expect(t.description).toBeTruthy();
      expect(t.inputSchema.type).toBe("object");
      expect(t.annotations?.readOnlyHint).toBe(true);
      expect(t.annotations?.destructiveHint).toBe(false);
    }
    const records = tools.find((t) => t.name === "websupport_dns_records_list")!;
    expect(records.inputSchema.required).toEqual(["service"]);
    expect(Object.keys(records.inputSchema.properties ?? {})).toEqual(
      expect.arrayContaining(["service", "page", "rowsPerPage", "sortBy", "descending", "filters"]),
    );
  });

  it("returns a clear error when a credentialed tool is called without env vars", async () => {
    const mcp = await connect(new WebSupportClient({ env: {} }), {});
    const res = await mcp.callTool({ name: "websupport_user_get", arguments: {} });
    expect(res.isError).toBe(true);
    expect((res.content as { text: string }[])[0]!.text).toMatch(/Missing WebSupport credentials/);
  });

  it("rejects invalid arguments via schema validation", async () => {
    const { client, calls } = recordingClient();
    const mcp = await connect(client);
    const res = await mcp.callTool({ name: "websupport_dns_records_list", arguments: {} });
    expect(res.isError).toBe(true);
    expect(calls).toHaveLength(0);
  });

  const cases: [string, Record<string, unknown>, string, string?][] = [
    ["websupport_auth_check", {}, "https://rest.websupport.sk/v2/check"],
    ["websupport_services_list", {}, "https://rest.websupport.sk/v1/user/self/service"],
    ["websupport_service_get", { serviceId: 1111 }, "https://rest.websupport.sk/v1/user/self/service/1111"],
    ["websupport_invoices_list", { page: 2, pagesize: 20 }, "https://rest.websupport.sk/v1/user/self/invoice?page=2&pagesize=20"],
    ["websupport_invoice_get", { invoiceId: "20000" }, "https://rest.websupport.sk/v1/user/self/invoice/20000"],
    ["websupport_invoice_get_by_order", { orderId: 5 }, "https://rest.websupport.sk/v1/user/self/invoice/by-order/5"],
    ["websupport_billing_profiles_list", { page: 1, pagesize: 20 }, "https://rest.websupport.sk/v1/user/self/billing?page=1&pagesize=20"],
    ["websupport_zones_list", {}, "https://rest.websupport.sk/v1/user/self/zone"],
    ["websupport_zone_get", { domain: "example.sk" }, "https://rest.websupport.sk/v1/user/self/zone/example.sk"],
    ["websupport_dns_zone_get", { service: 12345 }, "https://rest.websupport.sk/v2/service/12345/dns/zone"],
    [
      "websupport_dns_records_list",
      { service: 12345, page: 1, rowsPerPage: 10, filters: { type: ["A", "TXT"], name: "www" } },
      "https://rest.websupport.sk/v2/service/12345/dns/record?page=1&rowsPerPage=10&filters[name]=www&filters[type][]=A&filters[type][]=TXT",
    ],
    ["websupport_hostings_list", {}, "https://rest.websupport.sk/v1/user/self/hosting"],
    ["websupport_hosting_get", { hostingId: "abc-uuid" }, "https://rest.websupport.sk/v1/user/self/hosting/abc-uuid"],
    ["websupport_vhosts_list", { hostingId: 300000 }, "https://rest.websupport.sk/v1/user/self/hosting/300000/vhost"],
    ["websupport_vhost_get", { hostingId: 300000, vhostId: 114504 }, "https://rest.websupport.sk/v1/user/self/hosting/300000/vhost/114504"],
    ["websupport_hosting_size_stats", { hostingId: 1 }, "https://rest.websupport.sk/v1/user/self/hosting/1/size-stats"],
    ["websupport_hosting_domain_stats", { hostingId: 1 }, "https://rest.websupport.sk/v1/user/self/hosting/1/domain-stats"],
    ["websupport_hosting_ftp_stats", { hostingId: 1 }, "https://rest.websupport.sk/v1/user/self/hosting/1/ftp-stats"],
    ["websupport_ftp_accounts_list", { service: 77, page: 1 }, "https://rest.websupport.sk/v2/service/77/ftp-account?page=1"],
    ["websupport_ftp_account_get", { service: 77, ftpAccount: 3 }, "https://rest.websupport.sk/v2/service/77/ftp-account/3"],
    ["websupport_databases_list", { hostingId: 1 }, "https://rest.websupport.sk/v1/user/self/hosting/1/db"],
    ["websupport_database_get", { hostingId: 1, databaseId: 239365 }, "https://rest.websupport.sk/v1/user/self/hosting/1/db/239365"],
    ["websupport_database_users_list", { hostingId: 1 }, "https://rest.websupport.sk/v1/user/self/hosting/1/dbusers"],
    ["websupport_database_size_stats", { hostingId: 1, databaseId: 239365, interval: "hour", length: 12 }, "https://rest.websupport.sk/v1/user/self/hosting/1/db/239365/size-stats?interval=hour&length=12"],
    ["websupport_database_cpu_stats", { hostingId: 1, databaseId: 239365, interval: "minute", length: 5 }, "https://rest.websupport.sk/v1/user/self/hosting/1/db/239365/cpu-stats?interval=minute&length=5"],
    ["websupport_mailboxes_list", { hostingId: 300000 }, "https://rest.websupport.sk/v1/user/self/hosting/300000/mailbox"],
    ["websupport_mailbox_get", { hostingId: 300000, mailboxId: 1234 }, "https://rest.websupport.sk/v1/user/self/hosting/300000/mailbox/1234"],
    ["websupport_mail_size_stats", { hostingId: 1, interval: "hour", length: 12 }, "https://rest.websupport.sk/v1/user/self/hosting/1/mail/size-stats?interval=hour&length=12"],
    ["websupport_mail_domain_size_stats", { hostingId: 1, domain: "example.sk" }, "https://rest.websupport.sk/v1/user/self/hosting/1/mail/example.sk/size-stats"],
    ["websupport_vps_list", {}, "https://rest.websupport.sk/v1/user/self/vps"],
    ["websupport_vps_get", { vpsId: "katalyzer" }, "https://rest.websupport.sk/v1/user/self/vps/katalyzer"],
    ["websupport_vps_snapshots_list", { vpsId: 1 }, "https://rest.websupport.sk/v1/user/self/vps/1/snapshot"],
    ["websupport_vps_cpu_stats", { vpsId: 1, interval: "hour", length: 24 }, "https://rest.websupport.sk/v1/user/self/vps/1/cpu-stats?interval=hour&length=24"],
    ["websupport_vps_traffic_stats", { vpsId: 1 }, "https://rest.websupport.sk/v1/user/self/vps/1/traffic-stats"],
    ["websupport_domain_check", { domain: "example.sk" }, "https://rest.websupport.sk/v1/order/sk/validate/domain", "POST"],
    ["websupport_order_services_list", { market: "cz" }, "https://rest.websupport.sk/v1/order/cz"],
  ];

  it.each(cases)("%s calls %s", async (name, args, url, method) => {
    const { client, calls } = recordingClient();
    const mcp = await connect(client);
    const res = await mcp.callTool({ name, arguments: args });
    expect(res.isError).toBeFalsy();
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe(url);
    expect(calls[0]!.init.method).toBe(method ?? "GET");
    expect(JSON.parse((res.content as { text: string }[])[0]!.text)).toEqual({ ok: true });
  });

  it("uses WEBSUPPORT_USER_ID in v1 paths", async () => {
    const { client, calls } = recordingClient({ ...ENV, WEBSUPPORT_USER_ID: "4242" });
    const mcp = await connect(client);
    await mcp.callTool({ name: "websupport_user_get", arguments: {} });
    expect(calls[0]!.url).toBe("https://rest.websupport.sk/v1/user/4242");
  });

  it("does not send credentials on public domain endpoints", async () => {
    const { client, calls } = recordingClient({});
    const mcp = await connect(client, {});
    const res = await mcp.callTool({ name: "websupport_domain_check", arguments: { domain: "example.sk", market: "sk" } });
    expect(res.isError).toBeFalsy();
    expect((calls[0]!.init.headers as Record<string, string>).Authorization).toBeUndefined();
    expect(calls[0]!.init.body).toBe('{"domain":"example.sk"}');
  });

  it("surfaces API errors as tool errors", async () => {
    const fetch = vi.fn(async () => new Response('{"code":404,"message":"Zone not found"}', { status: 404 })) as unknown as typeof globalThis.fetch;
    const mcp = await connect(new WebSupportClient({ env: ENV, fetch }));
    const res = await mcp.callTool({ name: "websupport_zone_get", arguments: { domain: "nope.sk" } });
    expect(res.isError).toBe(true);
    expect((res.content as { text: string }[])[0]!.text).toContain("HTTP 404: Zone not found");
  });

  it("blocks path traversal in identifiers", async () => {
    const { client, calls } = recordingClient();
    const mcp = await connect(client);
    const res = await mcp.callTool({ name: "websupport_zone_get", arguments: { domain: "../invoice" } });
    expect(res.isError).toBe(true);
    expect(calls).toHaveLength(0);
  });
});

