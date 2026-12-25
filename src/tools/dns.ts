import { z } from "zod";
import { pathSegment, type Query } from "../client.js";
import { defineReadTool, type ToolDefinition } from "./types.js";
import { pick, v1Pagination, v2Pagination } from "./common.js";

const str = (v: unknown) => String(v);

export const DNS_RECORD_TYPES = [
  "A", "AAAA", "ANAME", "CAA", "CNAME", "DNSSEC", "MX", "NS", "SRV", "TXT", "CERT", "LOC", "SSHFP", "TLSA", "DS",
] as const;
/** Record types accepted by the v2 list filter (the spec omits DNSSEC and NS here). */
export const DNS_FILTER_TYPES = DNS_RECORD_TYPES.filter((t) => t !== "DNSSEC" && t !== "NS");

const service = z
  .string()
  .min(1)
  .describe(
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
];
