import { z } from "zod";
import { pathSegment, type Query } from "../client.js";
import { defineDestructiveTool, defineReadTool, defineWriteTool, type ToolDefinition } from "./types.js";
import { confirmFlag, idString, pick, pickBody, requireConfirm, v1Pagination, v2Pagination } from "./common.js";

const str = (v: unknown) => String(v);

export const DNS_RECORD_TYPES = [
  "A", "AAAA", "ANAME", "CAA", "CNAME", "DNSSEC", "MX", "NS", "SRV", "TXT", "CERT", "LOC", "SSHFP", "TLSA", "DS",
] as const;
/** Record types accepted by the v2 list filter (the spec omits DNSSEC and NS here). */
export const DNS_FILTER_TYPES = DNS_RECORD_TYPES.filter((t) => t !== "DNSSEC" && t !== "NS");

const service = idString(
  "Numeric service/zone ID of the DNS zone (from websupport_zones_list or websupport_services_list). " +
    "Must be the numeric ID, not the domain name: WebSupport API v2 returns 404 for a domain name and 200 for the numeric service ID.",
);

export const dnsTools: ToolDefinition[] = [
  defineReadTool({
    name: "websupport_zones_list",
    title: "List DNS zones",
    description: "Lists DNS zones of the account (v1 zone listing).",
    endpoint: "GET /v1/user/:id/zone",
    inputSchema: { ...v1Pagination },
    handler: (args, client) => client.get(client.userPath("/zone"), pick(args, ["page", "pagesize"])),
  }),
  defineReadTool({
    name: "websupport_zone_get",
    title: "Get DNS zone by domain name",
    description: "Returns a DNS zone detail (id, name, updateTime) looked up by domain name.",
    endpoint: "GET /v1/user/:id/zone/:domain_name",
    inputSchema: { domain: z.string().min(1).describe("Domain name of the zone, e.g. example.sk.") },
    handler: (args, client) => client.get(client.userPath(`/zone/${pathSegment(str(args.domain), "domain")}`)),
  }),
  defineReadTool({
    name: "websupport_dns_zone_get",
    title: "Get DNS zone (v2)",
    description: "Returns the v2 DNS zone detail of a service: name, lastCheck and dnssecSigning status.",
    endpoint: "GET /v2/service/{service}/dns/zone",
    inputSchema: { service },
    handler: (args, client) => client.get(`/v2/service/${pathSegment(str(args.service), "service")}/dns/zone`),
  }),
  defineReadTool({
    name: "websupport_dns_records_list",
    title: "List DNS records (v2)",
    description:
      "Lists DNS records of a service zone with pagination, sorting and server-side filters (v2 API; the v1 record listing is deprecated). " +
      "Returns { currentPage, rowsPerPage, totalPages, totalRecords, data }.",
    endpoint: "GET /v2/service/{service}/dns/record",
    inputSchema: {
      service,
      ...v2Pagination,
      filters: z
        .object({
          name: z.string().optional(),
          type: z.array(z.enum(DNS_FILTER_TYPES as [string, ...string[]])).optional(),
          content: z.string().optional(),
          ttl: z.number().int().optional(),
          note: z.string().optional(),
          priority: z.number().int().optional(),
          port: z.number().int().optional(),
          weight: z.number().int().optional(),
          flags: z.number().int().optional(),
          tag: z.array(z.enum(["issue", "issuewild", "iodef"])).optional(),
        })
        .optional()
        .describe("Server-side filters, sent as filters[key]=value (deepObject)."),
    },
    handler: (args, client) => {
      const query: Query = pick(args, ["page", "rowsPerPage", "sortBy", "descending"]);
      if (args.filters && typeof args.filters === "object") query.filters = args.filters as Query[string];
      return client.get(`/v2/service/${pathSegment(str(args.service), "service")}/dns/record`, query);
    },
  }),
  defineWriteTool({
    name: "websupport_dns_record_create",
    title: "Create DNS record (v2)",
    description:
      "Creates a DNS record in a service zone (v2). Supported types: A, AAAA, ANAME, CAA, CNAME, DNSSEC, MX, NS, SRV, TXT, CERT, LOC, SSHFP, TLSA, DS. " +
      "Successful creates return HTTP 204 with an empty body. Changes apply immediately on WebSupport DNS servers but may be cached elsewhere.",
    endpoint: "POST /v2/service/{service}/dns/record",
    annotations: { idempotentHint: false },
    inputSchema: {
      service,
      type: z.enum(DNS_RECORD_TYPES).describe("DNS record type."),
      name: z.string().min(1).describe("Record name: subdomain or @ for the zone apex."),
      content: z.string().nullable().optional().describe("Record content (IP, hostname, text, ...). Nullable per the v2 OpenAPI schema."),
      ttl: z.number().int().optional().describe("Time to live in seconds."),
      priority: z.number().int().nullable().optional().describe("Priority (MX, SRV, ...)."),
      port: z.number().int().nullable().optional().describe("Port (SRV)."),
      weight: z.number().int().nullable().optional().describe("Weight (SRV)."),
    },
    handler: (args, client) =>
      client.post(
        `/v2/service/${pathSegment(str(args.service), "service")}/dns/record`,
        pickBody(args, ["type", "name", "content", "ttl", "priority", "port", "weight"]),
      ),
  }),
  defineWriteTool({
    name: "websupport_dns_record_update",
    title: "Update DNS record (v2)",
    description:
      "Updates an existing DNS record (v2). Record type cannot be changed. `record` is the numeric record ID. Successful updates return HTTP 204.",
    endpoint: "PUT /v2/service/{service}/dns/record/{record}",
    annotations: { idempotentHint: true },
    inputSchema: {
      service,
      record: idString("Numeric DNS record ID."),
      name: z.string().min(1).optional().describe("Record name: subdomain or @ for the zone apex."),
      content: z.string().nullable().optional().describe("Record content."),
      ttl: z.number().int().optional().describe("Time to live in seconds."),
      priority: z.number().int().nullable().optional().describe("Priority (MX, SRV, ...)."),
      port: z.number().int().nullable().optional().describe("Port (SRV)."),
      weight: z.number().int().nullable().optional().describe("Weight (SRV)."),
    },
    handler: (args, client) =>
      client.put(
        `/v2/service/${pathSegment(str(args.service), "service")}/dns/record/${pathSegment(str(args.record), "record")}`,
        pickBody(args, ["name", "content", "ttl", "priority", "port", "weight"]),
      ),
  }),
  defineDestructiveTool({
    name: "websupport_dns_record_delete",
    title: "Delete DNS record (v2)",
    description:
      "Deletes a DNS record (v2). Requires confirm: true. `record` is the numeric record ID. Successful deletes return HTTP 204.",
    endpoint: "DELETE /v2/service/{service}/dns/record/{record}",
    annotations: { idempotentHint: true },
    inputSchema: {
      service,
      record: idString("Numeric DNS record ID."),
      confirm: confirmFlag,
    },
    handler: (args, client) => {
      requireConfirm(args, "websupport_dns_record_delete");
      return client.delete(
        `/v2/service/${pathSegment(str(args.service), "service")}/dns/record/${pathSegment(str(args.record), "record")}`,
      );
    },
  }),
];
