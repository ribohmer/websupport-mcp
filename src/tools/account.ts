import { z } from "zod";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { pathSegment } from "../client.js";
import { WebSupportConfigError } from "../errors.js";
import { defineDestructiveTool, defineReadTool, type ToolDefinition } from "./types.js";
import { idString, optionalConfirmFlag, pick, requireConfirm, v1Pagination } from "./common.js";

const str = (v: unknown) => String(v);

/** Turns the v1 `{ id, pdf }` invoice payload into a short summary plus an embedded PDF resource. */
export function formatInvoicePdfResult(result: unknown, args: Record<string, unknown>): CallToolResult {
  if (!result || typeof result !== "object") {
    throw new WebSupportConfigError("Invoice PDF response was empty or not a JSON object.");
  }
  const body = result as { id?: unknown; pdf?: unknown };
  const pdf = typeof body.pdf === "string" ? body.pdf.replace(/\s+/g, "") : "";
  if (!pdf) {
    throw new WebSupportConfigError("Invoice PDF response did not include a base64 `pdf` field.");
  }
  const invoiceId = body.id !== undefined && body.id !== null && String(body.id).trim() ? String(body.id) : str(args.invoiceId);
  const bytes = Buffer.from(pdf, "base64").byteLength;
  return {
    content: [
      {
        type: "text",
        text: `Invoice ${invoiceId} PDF (${bytes} bytes). The file is attached as an embedded application/pdf resource.`,
      },
      {
        type: "resource",
        resource: {
          uri: `websupport://invoice/${invoiceId}.pdf`,
          mimeType: "application/pdf",
          blob: pdf,
        },
      },
    ],
  };
}

export const accountTools: ToolDefinition[] = [
  defineReadTool({
    name: "websupport_auth_check",
    title: "Verify API credentials",
    description: "Checks whether the configured WebSupport API credentials are valid. Returns { verified: boolean }.",
    endpoint: "GET /v2/check",
    inputSchema: {},
    handler: (_args, client) => client.get("/v2/check"),
  }),
  defineReadTool({
    name: "websupport_user_get",
    title: "Get account details",
    description:
      "Returns details of the WebSupport account (login, contact data, credit, billing profiles). Uses WEBSUPPORT_USER_ID or \"self\".",
    endpoint: "GET /v1/user/:id",
    inputSchema: {},
    handler: (_args, client) => client.get(client.userPath()),
  }),
  defineReadTool({
    name: "websupport_billing_profiles_list",
    title: "List billing profiles",
    description: "Lists billing profiles of the account (id, profile name, default flag, address and tax identifiers).",
    endpoint: "GET /v1/user/:id/billing",
    inputSchema: { ...v1Pagination },
    handler: (args, client) => client.get(client.userPath("/billing"), pick(args, ["page", "pagesize"])),
  }),
  defineReadTool({
    name: "websupport_services_list",
    title: "List services",
    description: "Lists all services (domains, hostings, VPS, ...) of the account with status, expiration and price.",
    endpoint: "GET /v1/user/:id/service",
    inputSchema: {},
    handler: (_args, client) => client.get(client.userPath("/service")),
  }),
  defineReadTool({
    name: "websupport_service_get",
    title: "Get service detail",
    description: "Returns detail of one service by its service ID.",
    endpoint: "GET /v1/user/:id/service/:serviceId",
    inputSchema: { serviceId: idString("Service ID.") },
    handler: (args, client) => client.get(client.userPath(`/service/${pathSegment(str(args.serviceId), "serviceId")}`)),
  }),
  defineReadTool({
    name: "websupport_invoices_list",
    title: "List invoices",
    description:
      "Lists invoices of the account. Types: invoice (real tax document), proforma, payed-by-credit (informative).",
    endpoint: "GET /v1/user/:userId/invoice",
    inputSchema: { ...v1Pagination },
    handler: (args, client) => client.get(client.userPath("/invoice"), pick(args, ["page", "pagesize"])),
  }),
  defineReadTool({
    name: "websupport_invoice_get",
    title: "Get invoice detail",
    description: "Returns detail of one invoice (items, prices, billing data) by invoice ID.",
    endpoint: "GET /v1/user/:userId/invoice/:id",
    inputSchema: { invoiceId: idString("Invoice ID.") },
    handler: (args, client) => client.get(client.userPath(`/invoice/${pathSegment(str(args.invoiceId), "invoiceId")}`)),
  }),
  defineReadTool({
    name: "websupport_invoice_get_by_order",
    title: "Get unpaid invoice by order ID",
    description: "Returns the unpaid invoice belonging to an order, looked up by order ID.",
    endpoint: "GET /v1/user/:userId/invoice/by-order/:orderId",
    inputSchema: { orderId: idString("Order ID.") },
    handler: (args, client) =>
      client.get(client.userPath(`/invoice/by-order/${pathSegment(str(args.orderId), "orderId")}`)),
  }),
  defineReadTool({
    name: "websupport_invoice_pdf",
    title: "Get invoice PDF",
    description:
      "Downloads an invoice PDF. Returns a short text summary (invoice ID and decoded byte size) plus the PDF as an MCP embedded resource " +
      "(uri websupport://invoice/<invoiceId>.pdf, mimeType application/pdf) so clients can save the file without putting the base64 payload into model text context.",
    endpoint: "GET /v1/user/:userId/invoice/:id/pdf",
    inputSchema: { invoiceId: idString("Invoice ID.") },
    handler: (args, client) =>
      client.get(client.userPath(`/invoice/${pathSegment(str(args.invoiceId), "invoiceId")}/pdf`)),
    formatResult: formatInvoicePdfResult,
  }),
];

export const domainTools: ToolDefinition[] = [
  defineReadTool({
    name: "websupport_domain_check",
    title: "Check domain availability and price",
    description:
      "Validates a domain name and checks its availability and price (public validation endpoint, creates no order). " +
      'An unavailable domain is reported as status "error" with errors.domain, e.g. "Domain is taken.".',
    endpoint: "POST /v1/order/:market/validate/domain",
    inputSchema: {
      domain: z.string().min(3).describe("Full domain name with TLD, e.g. example.sk."),
      market: z.enum(["sk", "cz", "hu", "at"]).default("sk").describe("Market / currency: sk, cz, hu or at."),
    },
    handler: (args, client) =>
      client.request({
        method: "POST",
        path: `/v1/order/${pathSegment(str(args.market ?? "sk"), "market")}/validate/domain`,
        body: { domain: str(args.domain).trim() },
        auth: false,
      }),
  }),
  defineReadTool({
    name: "websupport_order_services_list",
    title: "List orderable services and prices",
    description: "Lists services available for order with their price plans (public endpoint, no credentials needed).",
    endpoint: "GET /v1/order/:market",
    inputSchema: {
      market: z.enum(["sk", "cz", "hu", "at"]).default("sk").describe("Market: sk, cz, hu or at."),
    },
    handler: (args, client) =>
      client.get(`/v1/order/${pathSegment(str(args.market ?? "sk"), "market")}`, undefined, false),
  }),
  defineDestructiveTool({
    name: "websupport_order_create",
    title: "Create or dry-run an order",
    description:
      "Creates an order for new services (v1 POST /v1/user/:id/order). Defaults to dryRun: true, which sends ?dryRun=1 and only validates. " +
      "A real paid order requires dryRun: false AND confirm: true. Each service object needs type plus the fields used by the matching validate endpoint.",
    endpoint: "POST /v1/user/:id/order",
    annotations: { idempotentHint: false },
    inputSchema: {
      services: z
        .array(
          z
            .object({
              type: z.string().min(1).describe("Service type, e.g. domain, credit or vps."),
            })
            .catchall(z.unknown()),
        )
        .min(1)
        .describe("Services to order. Same attribute shape as the public validate endpoints."),
      note: z.string().optional().describe("Optional note for the WebSupport helpdesk."),
      dryRun: z
        .boolean()
        .default(true)
        .describe("When true (default), sends ?dryRun=1 and does not place a paid order."),
      confirm: optionalConfirmFlag,
    },
    handler: (args, client) => {
      const dryRun = args.dryRun !== false;
      if (!dryRun) requireConfirm(args, "websupport_order_create (dryRun: false)");
      const body: Record<string, unknown> = { services: args.services };
      if (args.note !== undefined) body.note = args.note;
      return client.post(client.userPath("/order"), body, dryRun ? { dryRun: 1 } : undefined);
    },
  }),
];
