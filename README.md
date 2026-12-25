# websupport-mcp

MCP server for the [WebSupport REST API](https://rest.websupport.sk/docs) (v1 + v2), written in TypeScript (Node.js, ESM) and using the stdio transport.

**Wave 1 contains read-only tools only.** The tool registry is tiered (`read` / `write` / `destructive`) so write and destructive tools can be added later behind explicit opt-in flags.

## Requirements

- Node.js >= 20

## Install and build

```bash
npm install
npm run build
npm test
npm run smoke   # builds and runs a real stdio handshake (initialize + tools/list)
```

## Obtaining WebSupport API credentials

Follow these steps to create the API key and secret used by this connector. Official guide: [API keys](https://www.websupport.sk/podpora/kb/api-keys/).

1. Sign in to [WebAdmin](https://admin.websupport.sk).
2. Click your **account name** in the top right and choose **Security & login** (**Zabezpečenie a prihlásenie**).
3. In the left menu, open **API authentication** (**API autentifikácia**).
4. Click **Generate new API access** (**Vygenerovať nový API prístup**) and choose standard API access (not DynDNS, which is only for dynamic IP updates).
5. From the generated key details, copy **Identifier** (**Identifikátor** → `WEBSUPPORT_API_KEY`) and **Secret key** (**Tajný kľúč** → `WEBSUPPORT_API_SECRET`).

## Configuration

| Variable | Required | Description |
|---|---|---|
| `WEBSUPPORT_API_KEY` | yes, for authenticated tools | API key generated in the WebSupport admin |
| `WEBSUPPORT_API_SECRET` | yes, for authenticated tools | API secret used to sign requests (never sent) |
| `WEBSUPPORT_USER_ID` | no | User id for `/v1/user/:id/...` paths. Default `self`. |
| `WEBSUPPORT_ALLOW_WRITE` | no | Reserved for future write tools (`1`/`true`). Has no effect in Wave 1. |
| `WEBSUPPORT_ALLOW_DESTRUCTIVE` | no | Reserved for future destructive tools. Has no effect in Wave 1. |

Credentials are resolved lazily: the server starts and lists tools even without them, and a tool that needs them fails with a clear error when called. The two public domain tools (`websupport_domain_check`, `websupport_order_services_list`) work without credentials.

MCP client config:

```json
{
  "mcpServers": {
    "websupport": {
      "command": "node",
      "args": ["/absolute/path/to/websupport-mcp/dist/index.js"],
      "env": {
        "WEBSUPPORT_API_KEY": "...",
        "WEBSUPPORT_API_SECRET": "..."
      }
    }
  }
}
```

## Authentication

Verified from the official docs ([v1 intro](https://rest.websupport.sk/docs/v1.intro), [v2 intro](https://rest.websupport.sk/v2/docs/intro)):

- HTTP Basic auth: username = API key, password = lowercase hex HMAC-SHA1 of the canonical request, keyed with the secret.
- Canonical request: `{METHOD} {path} {unix timestamp}`, e.g. `GET /v1/user/self 1548240417`.
- Date header with the same timestamp, ISO 8601 **basic** format in GMT: `YYYYMMDDTHHMMSSZ`. v1 uses `Date`, v2 uses `X-Date`.
- v2 uses the same HMAC-SHA1 Basic scheme as v1; only the date header name differs.

**Query string:** both intros show the query inside the canonical path in their prose example (`GET /v1/some/url?attributes=123&some=aaa 1548240417`), but every official code sample signs only `$path`, and the official v2 Swagger UI signs `url.pathname`, which excludes the query. This client signs the path **without** the query string. This has not been verified against a live account by this project.

## Tools (Wave 1, all read-only)

| Tool | Endpoint |
|---|---|
| `websupport_auth_check` | `GET /v2/check` |
| `websupport_user_get` | `GET /v1/user/:id` |
| `websupport_services_list` | `GET /v1/user/:id/service` |
| `websupport_service_get` | `GET /v1/user/:id/service/:serviceId` |
| `websupport_invoices_list` | `GET /v1/user/:userId/invoice` (`page`, `pagesize`) |
| `websupport_invoice_get` | `GET /v1/user/:userId/invoice/:id` |
| `websupport_invoice_get_by_order` | `GET /v1/user/:userId/invoice/by-order/:orderId` |
| `websupport_invoice_pdf` | `GET /v1/user/:userId/invoice/:id/pdf` (base64 PDF) |
| `websupport_domain_check` | `POST /v1/order/:market/validate/domain` (public, validation only) |
| `websupport_order_services_list` | `GET /v1/order/:market` (public) |
| `websupport_zones_list` | `GET /v1/user/:id/zone` (`page`, `pagesize`) |
| `websupport_zone_get` | `GET /v1/user/:id/zone/:domain_name` |
| `websupport_dns_zone_get` | `GET /v2/service/{service}/dns/zone` (`service` = numeric service/zone ID, not the domain name) |
| `websupport_dns_records_list` | `GET /v2/service/{service}/dns/record` (paging, sorting, `filters[...]`; `service` = numeric service/zone ID, not the domain name) |
| `websupport_hostings_list` | `GET /v1/user/:id/hosting` (`page`, `pagesize`) |
| `websupport_hosting_get` | `GET /v1/user/:id/hosting/:id-or-uuid` |
| `websupport_vhosts_list` | `GET /v1/user/:id/hosting/:id/vhost` |
| `websupport_vhost_get` | `GET /v1/user/:id/hosting/:id/vhost/:id` |
| `websupport_hosting_size_stats` | `GET /v1/user/:id/hosting/:id/size-stats` |
| `websupport_hosting_domain_stats` | `GET /v1/user/:id/hosting/:id/domain-stats` |
| `websupport_hosting_ftp_stats` | `GET /v1/user/:id/hosting/:id/ftp-stats` |
| `websupport_ftp_accounts_list` | `GET /v2/service/{service}/ftp-account` (paging, sorting; `service` = numeric Hosting Assignment ID from `websupport_services_list`) |
| `websupport_ftp_account_get` | `GET /v2/service/{service}/ftp-account/{ftpAccount}` (`service` = numeric Hosting Assignment ID from `websupport_services_list`) |
| `websupport_databases_list` | `GET /v1/user/:id/hosting/:id/db` |
| `websupport_database_get` | `GET /v1/user/:id/hosting/:id/db/:id` |
| `websupport_vps_list` | `GET /v1/user/:id/vps` |
| `websupport_vps_get` | `GET /v1/user/:id/vps/:id-or-name` |
| `websupport_vps_snapshots_list` | `GET /v1/user/:id/vps/:id-or-name/snapshot` |
| `websupport_vps_cpu_stats` | `GET /v1/user/:id/vps/:id-or-name/cpu-stats` (`interval`, `length`) |
| `websupport_vps_traffic_stats` | `GET /v1/user/:id/vps/:id-or-name/traffic-stats` (`interval`, `length`) |

Every tool is annotated `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`.

For `websupport_dns_zone_get` and `websupport_dns_records_list`, `service` must be the **numeric service/zone ID** from `websupport_zones_list` or `websupport_services_list`. Passing a domain name returns HTTP 404 from WebSupport API v2; the numeric service ID returns HTTP 200.

For `websupport_ftp_accounts_list` and `websupport_ftp_account_get`, `service` must be the numeric **Hosting Assignment** service ID from `websupport_services_list` (for example where `serviceName === "Hosting Assignment"`). Do not use the parent `Hosting` pack ID from `websupport_hostings_list`; that ID returns HTTP 404 `SupportHostingStorage model not found`.

## Project layout

```
src/
  index.ts          stdio entrypoint
  server.ts         MCP server, tool registration, error mapping
  auth.ts           HMAC-SHA1 signing, date header
  client.ts         WebSupportClient, query serialization, lazy credentials
  errors.ts         WebSupportApiError, WebSupportConfigError
  tools/
    types.ts        ToolDefinition, risk tiers, read-only annotations
    registry.ts     tool list + tier gating policy
    common.ts       shared zod fragments
    account.ts      account, services, invoices, domains
    dns.ts          zones and DNS records
    hosting.ts      hostings, vhosts, stats, FTP, databases
    vps.ts          VPS, snapshots, stats
tests/              unit tests (vitest, mocked fetch, in-memory MCP transport)
scripts/            stdio smoke test
```

## Adding write tools later

Give a tool `risk: "write"` or `risk: "destructive"`. `selectTools()` registers it only when the matching env flag is set, so it is otherwise invisible in `tools/list`. Destructive tools should additionally require a per-call `confirm: true` argument.
