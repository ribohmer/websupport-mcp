import { z } from "zod";
import { pathSegment } from "../client.js";
import { defineDestructiveTool, defineReadTool, type ToolDefinition } from "./types.js";
import { idString, optionalConfirmFlag, pick, requireConfirm, v1Pagination } from "./common.js";

const str = (v: unknown) => String(v);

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
    title: "Get invoice PDF (base64)",
    description:
      "Returns an invoice PDF as base64 (JSON { id, pdf }). The PDF can be large; prefer it only when the file is needed.",
    endpoint: "GET /v1/user/:userId/invoice/:id/pdf",
    inputSchema: { invoiceId: idString("Invoice ID.") },
    handler: (args, client) =>
      client.get(client.userPath(`/invoice/${pathSegment(str(args.invoiceId), "invoiceId")}/pdf`)),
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
