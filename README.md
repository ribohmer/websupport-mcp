# websupport-mcp

This is an unofficial community MCP connector maintained by [RBH Technology](https://www.rbh.sk). It is not officially affiliated with WebSupport.

MCP server for the [WebSupport REST API](https://rest.websupport.sk/docs) (v1 + v2), written in TypeScript (Node.js, ESM).

Two transports are supported:

- **Remote HTTPS** (`https://websupport-mcp.rbh.sk/mcp`) — stateless Streamable HTTP, zero key storage, Marketplace-ready.
- **Local stdio** — the original process transport for desktop MCP clients.

**Default mode is read-only.** Write tools register only when writes are enabled (`WEBSUPPORT_ALLOW_WRITE=1` / `true` for stdio, or `X-WebSupport-Allow-Write: 1` / `true` for remote HTTPS). Destructive tools register only when writes are enabled **and** destructive access is enabled (`WEBSUPPORT_ALLOW_DESTRUCTIVE` or `X-WebSupport-Allow-Destructive`). Every destructive tool also requires `confirm: true` on the call.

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
| `WEBSUPPORT_ALLOW_WRITE` | no | Set to `1` or `true` to register write tools. Unset by default. |
| `WEBSUPPORT_ALLOW_DESTRUCTIVE` | no | Set to `1` or `true` to register destructive tools. Also requires `WEBSUPPORT_ALLOW_WRITE`. Unset by default. |

Credentials are resolved lazily: the server starts and lists tools even without them, and a tool that needs them fails with a clear error when called. The two public domain tools (`websupport_domain_check`, `websupport_order_services_list`) work without credentials.

### Local stdio

```bash
npm run build
npm start
```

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

To enable writes, add `"WEBSUPPORT_ALLOW_WRITE": "1"`. To also enable deletes, reboots, snapshot restore and paid orders, add `"WEBSUPPORT_ALLOW_DESTRUCTIVE": "1"` as well.

### Remote HTTPS (Streamable HTTP)

The hosted Marketplace endpoint is `https://websupport-mcp.rbh.sk/mcp`. Each request is independent: credentials are read from HTTP headers and are never stored, cached, or logged.

| Header | Required | Description |
|---|---|---|
| `X-WebSupport-API-Key` | for authenticated tools | Same value as `WEBSUPPORT_API_KEY` |
| `X-WebSupport-API-Secret` | for authenticated tools | Same value as `WEBSUPPORT_API_SECRET` |
| `X-WebSupport-Allow-Write` | no | `1` or `true` enables write tools |
| `X-WebSupport-Allow-Destructive` | no | `1` or `true` together with allow-write enables destructive tools |

`initialize` and `tools/list` succeed without credentials so a client can inspect tools during setup. Authenticated tool calls without headers return a clear missing-credentials error. The API base URL is never taken from request headers.

Run the same server locally:

```bash
npm run build
HOST=0.0.0.0 PORT=8080 npm run start:http
```

`GET /health` returns `{ "status": "ok", "service": "websupport-mcp", "version": "0.1.0" }`. Optional process env: `WEBSUPPORT_API_BASE_URL` (https only; defaults to `https://rest.websupport.sk`).

Marketplace / Grok Bot plugin config lives in `.cursor-plugin/plugin.json` and `mcp.json`.

## Safety

- Leave both allow flags unset on a production account unless you intend to change it.
- Destructive tools (`*_delete`, `websupport_vps_reboot`, `websupport_vps_snapshot_restore`, `websupport_order_create`) refuse to run unless `confirm` is `true`. The refusal happens before any HTTP request.
- `websupport_order_create` defaults to `dryRun: true`, which sends `?dryRun=1` and only validates. A real paid order requires `dryRun: false` **and** `confirm: true`.
- Unit tests mock `fetch`. Do not point write or destructive tools at a live production account while developing.

## Authentication

Verified from the official docs ([v1 intro](https://rest.websupport.sk/docs/v1.intro), [v2 intro](https://rest.websupport.sk/v2/docs/intro)):

- HTTP Basic auth: username = API key, password = lowercase hex HMAC-SHA1 of the canonical request, keyed with the secret.
- Canonical request: `{METHOD} {path} {unix timestamp}`, e.g. `GET /v1/user/self 1548240417`.
- Date header with the same timestamp, ISO 8601 **basic** format in GMT: `YYYYMMDDTHHMMSSZ`. v1 uses `Date`, v2 uses `X-Date`.
- v2 uses the same HMAC-SHA1 Basic scheme as v1; only the date header name differs.
- POST/PUT send `Content-Type: application/json`. Successful v2 writes and some v1 snapshot operations return HTTP 204 with an empty body.

**Query string:** both intros show the query inside the canonical path in their prose example (`GET /v1/some/url?attributes=123&some=aaa 1548240417`), but every official code sample signs only `$path`, and the official v2 Swagger UI signs `url.pathname`, which excludes the query. This client signs the path **without** the query string. Signing without the query string has been verified against a live WebSupport account, including paginated v2 DNS list queries with `rowsPerPage=100`.

## Tools

Default registration is **38 read-only tools**. Enabling writes adds 8 write tools (**46** total). Enabling writes and destructive access adds 8 destructive tools (**54** total).

### Read (always registered) — 38 tools

| Tool | Endpoint |
|---|---|
| `websupport_auth_check` | `GET /v2/check` |
| `websupport_user_get` | `GET /v1/user/:id` |
| `websupport_billing_profiles_list` | `GET /v1/user/:id/billing` (`page`, `pagesize`) |
| `websupport_services_list` | `GET /v1/user/:id/service` |
| `websupport_service_get` | `GET /v1/user/:id/service/:serviceId` |
| `websupport_invoices_list` | `GET /v1/user/:userId/invoice` (`page`, `pagesize`) |
| `websupport_invoice_get` | `GET /v1/user/:userId/invoice/:id` |
| `websupport_invoice_get_by_order` | `GET /v1/user/:userId/invoice/by-order/:orderId` |
| `websupport_invoice_pdf` | `GET /v1/user/:userId/invoice/:id/pdf` (embedded PDF resource + short text summary) |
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
| `websupport_database_users_list` | `GET /v1/user/:id/hosting/:id/dbusers` |
| `websupport_database_size_stats` | `GET /v1/user/:id/hosting/:id/db/:id/size-stats` (`interval` day/hour, `length`) |
| `websupport_database_cpu_stats` | `GET /v1/user/:id/hosting/:id/db/:id/cpu-stats` (`interval` day/hour/minute, `length`) |
| `websupport_mailboxes_list` | `GET /v1/user/:id/hosting/:id/mailbox` |
| `websupport_mailbox_get` | `GET /v1/user/:id/hosting/:id/mailbox/:id` |
| `websupport_mail_size_stats` | `GET /v1/user/:id/hosting/:id/mail/size-stats` (`interval` day/hour, `length`) |
| `websupport_mail_domain_size_stats` | `GET /v1/user/:id/hosting/:id/mail/:domain/size-stats` (`interval` day/hour, `length`) |
| `websupport_vps_list` | `GET /v1/user/:id/vps` |
| `websupport_vps_get` | `GET /v1/user/:id/vps/:id-or-name` |
| `websupport_vps_snapshots_list` | `GET /v1/user/:id/vps/:id-or-name/snapshot` |
| `websupport_vps_cpu_stats` | `GET /v1/user/:id/vps/:id-or-name/cpu-stats` (`interval`, `length`) |
| `websupport_vps_traffic_stats` | `GET /v1/user/:id/vps/:id-or-name/traffic-stats` (`interval`, `length`) |

Read tools are annotated `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`.

`websupport_invoice_pdf` returns a short text summary (invoice ID and decoded byte size) plus the PDF as an MCP embedded resource (`type: "resource"`, `uri: websupport://invoice/<invoiceId>.pdf`, `mimeType: application/pdf`). The base64 payload stays in the resource blob so it is not stuffed into the model text context.

### Write (`WEBSUPPORT_ALLOW_WRITE=1`) — 8 tools

| Tool | Endpoint |
|---|---|
| `websupport_dns_record_create` | `POST /v2/service/{service}/dns/record` |
| `websupport_dns_record_update` | `PUT /v2/service/{service}/dns/record/{record}` |
| `websupport_database_create` | `POST /v1/user/:id/hosting/:id/db` |
| `websupport_ftp_account_create` | `POST /v2/service/{service}/ftp-account` |
| `websupport_ftp_account_update` | `PUT /v2/service/{service}/ftp-account/{ftpAccount}` |
| `websupport_mailbox_create` | `POST /v1/user/:id/hosting/:id/domain/:id/mailbox` |
| `websupport_mailbox_update` | `POST /v1/user/:id/hosting/:id/domain/:id/mailbox/:id` (v1 uses POST, not PUT) |
| `websupport_vps_snapshot_create` | `POST /v1/user/:id/vps/:id-or-name/snapshot` |

Write tools are annotated `readOnlyHint: false`, `destructiveHint: false`. Creates use `idempotentHint: false`; updates use `idempotentHint: true`.

Mailbox create/update/delete need `domainId` from `websupport_mailboxes_list` or `websupport_mailbox_get`. Create `email` is the local part only (`foo` for `foo@example.sk`).

### Destructive (`WEBSUPPORT_ALLOW_WRITE=1` and `WEBSUPPORT_ALLOW_DESTRUCTIVE=1`) — 8 tools

| Tool | Endpoint |
|---|---|
| `websupport_dns_record_delete` | `DELETE /v2/service/{service}/dns/record/{record}` |
| `websupport_database_delete` | `DELETE /v1/user/:id/hosting/:id/db/:id` |
| `websupport_ftp_account_delete` | `DELETE /v2/service/{service}/ftp-account/{ftpAccount}` |
| `websupport_mailbox_delete` | `DELETE /v1/user/:id/hosting/:id/domain/:id/mailbox/:id` |
| `websupport_vps_reboot` | `PUT /v1/user/:id/vps/:id-or-name/reboot` |
| `websupport_vps_snapshot_restore` | `POST /v1/user/:id/vps/:id-or-name/snapshot/:snapshot-name` |
| `websupport_vps_snapshot_delete` | `DELETE /v1/user/:id/vps/:id-or-name/snapshot/:snapshot-name` |
| `websupport_order_create` | `POST /v1/user/:id/order` (`?dryRun=1` by default) |

Destructive tools are annotated `readOnlyHint: false`, `destructiveHint: true`. Deletes use `idempotentHint: true`; reboot, snapshot restore and order create use `idempotentHint: false`. Each of these tools requires `confirm: true`, except `websupport_order_create` when `dryRun` is true (the default).

For `websupport_dns_zone_get`, `websupport_dns_records_list` and the DNS write/delete tools, `service` must be the **numeric service/zone ID** from `websupport_zones_list` or `websupport_services_list`. Passing a domain name returns HTTP 404 from WebSupport API v2; the numeric service ID returns HTTP 200.

For FTP v2 tools, `service` must be the numeric **Hosting Assignment** service ID from `websupport_services_list` (for example where `serviceName === "Hosting Assignment"`). Do not use the parent `Hosting` pack ID from `websupport_hostings_list`; that ID returns HTTP 404 `SupportHostingStorage model not found`.

DNS create/update fields follow the official v2 OpenAPI schemas (`CreateRecordRequest`, `UpdateRecordRequest`): `type`, `name`, `content`, `ttl`, `priority`, `port`, `weight`. FTP create/update fields follow `CreateFtpAccountRequest` / `UpdateFtpAccountRequest`.

## Project layout

```
src/
  index.ts          stdio entrypoint
  http.ts           stateless Streamable HTTP entrypoint
  server.ts         MCP server, tool registration, error mapping
  auth.ts           HMAC-SHA1 signing, date header
  client.ts         WebSupportClient, query serialization, lazy credentials
  errors.ts         WebSupportApiError, WebSupportConfigError
  tools/
    types.ts        ToolDefinition, risk tiers, annotations
    registry.ts     tool list + tier gating policy
    common.ts       shared zod fragments, confirm gate
    account.ts      account, billing, services, invoices, domains, orders
    dns.ts          zones and DNS records
    hosting.ts      hostings, vhosts, stats, FTP, databases, mailboxes
    vps.ts          VPS, snapshots, stats
tests/              unit tests (vitest, mocked fetch, in-memory MCP transport)
scripts/            stdio smoke test
```

## Risk tiers

`selectTools()` registers a tool only when its tier is enabled, so disabled tools are invisible in `tools/list` and cannot be called. Destructive tools additionally require writes to be enabled, and every destructive handler refuses the call unless `confirm` is `true`.
