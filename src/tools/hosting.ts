import { pathSegment } from "../client.js";
import { defineReadTool, type ToolDefinition } from "./types.js";
import { idString, pick, v1Pagination, v2Pagination } from "./common.js";

const str = (v: unknown) => String(v);
const hostingId = idString("Hosting ID or UUID (see websupport_hostings_list).");
const ftpService = idString(
  "Numeric Hosting Assignment service ID from websupport_services_list (e.g. where serviceName === \"Hosting Assignment\"). " +
    "Must be the Hosting Assignment ID, not the parent Hosting pack ID from websupport_hostings_list: " +
    "the parent pack ID returns HTTP 404 SupportHostingStorage model not found.",
);
const hp = (args: Record<string, unknown>) => pathSegment(str(args.hostingId), "hostingId");

export const hostingTools: ToolDefinition[] = [
  defineReadTool({
    name: "websupport_hostings_list",
    title: "List hostings",
    description: "Lists hostings of the account (id, name, uuid).",
    endpoint: "GET /v1/user/:id/hosting",
    inputSchema: { ...v1Pagination },
    handler: (args, client) => client.get(client.userPath("/hosting"), pick(args, ["page", "pagesize"])),
  }),
  defineReadTool({
    name: "websupport_hosting_get",
    title: "Get hosting detail",
    description: "Returns a hosting detail by hosting ID or UUID.",
    endpoint: "GET /v1/user/:id/hosting/:id-or-uuid",
    inputSchema: { hostingId },
    handler: (args, client) => client.get(client.userPath(`/hosting/${hp(args)}`)),
  }),
  defineReadTool({
    name: "websupport_vhosts_list",
    title: "List vhosts (web domains)",
    description: "Lists webhosting domains (vhosts) of a hosting with their PHP and storage settings.",
    endpoint: "GET /v1/user/:id/hosting/:id/vhost",
    inputSchema: { hostingId },
    handler: (args, client) => client.get(client.userPath(`/hosting/${hp(args)}/vhost`)),
  }),
  defineReadTool({
    name: "websupport_vhost_get",
    title: "Get vhost detail",
    description: "Returns detail of one vhost (web domain) of a hosting.",
    endpoint: "GET /v1/user/:id/hosting/:id/vhost/:id",
    inputSchema: { hostingId, vhostId: idString("Vhost ID.") },
    handler: (args, client) =>
      client.get(client.userPath(`/hosting/${hp(args)}/vhost/${pathSegment(str(args.vhostId), "vhostId")}`)),
  }),
  defineReadTool({
    name: "websupport_hosting_size_stats",
    title: "Get hosting disk usage",
    description: "Returns disk usage of a hosting: used, free and available space.",
    endpoint: "GET /v1/user/:id/hosting/:id/size-stats",
    inputSchema: { hostingId },
    handler: (args, client) => client.get(client.userPath(`/hosting/${hp(args)}/size-stats`)),
  }),
  defineReadTool({
    name: "websupport_hosting_domain_stats",
    title: "Get hosting domain usage",
    description: "Returns how many domains of a hosting are used, free and available.",
    endpoint: "GET /v1/user/:id/hosting/:id/domain-stats",
    inputSchema: { hostingId },
    handler: (args, client) => client.get(client.userPath(`/hosting/${hp(args)}/domain-stats`)),
  }),
  defineReadTool({
    name: "websupport_hosting_ftp_stats",
    title: "Get hosting FTP usage",
    description: "Returns FTP space usage of a hosting: used, free and available.",
    endpoint: "GET /v1/user/:id/hosting/:id/ftp-stats",
    inputSchema: { hostingId },
    handler: (args, client) => client.get(client.userPath(`/hosting/${hp(args)}/ftp-stats`)),
  }),
  defineReadTool({
    name: "websupport_ftp_accounts_list",
    title: "List FTP accounts (v2)",
    description:
      "Lists FTP accounts of a hosting service with pagination (v2 API; the v1 FTP listing is deprecated). Passwords are not part of the response.",
    endpoint: "GET /v2/service/{service}/ftp-account",
    inputSchema: {
      service: ftpService,
      ...v2Pagination,
    },
    handler: (args, client) =>
      client.get(
        `/v2/service/${pathSegment(str(args.service), "service")}/ftp-account`,
        pick(args, ["page", "rowsPerPage", "sortBy", "descending"]),
      ),
  }),
  defineReadTool({
    name: "websupport_ftp_account_get",
    title: "Get FTP account (v2)",
    description: "Returns detail of one FTP account of a hosting service (v2 API).",
    endpoint: "GET /v2/service/{service}/ftp-account/{ftpAccount}",
    inputSchema: {
      service: ftpService,
      ftpAccount: idString("FTP account ID."),
    },
    handler: (args, client) =>
      client.get(
        `/v2/service/${pathSegment(str(args.service), "service")}/ftp-account/${pathSegment(str(args.ftpAccount), "ftpAccount")}`,
      ),
  }),
  defineReadTool({
    name: "websupport_databases_list",
    title: "List databases",
    description: "Lists databases of a hosting (name, user, type, domain, note).",
    endpoint: "GET /v1/user/:id/hosting/:id/db",
    inputSchema: { hostingId },
    handler: (args, client) => client.get(client.userPath(`/hosting/${hp(args)}/db`)),
  }),
  defineReadTool({
    name: "websupport_database_get",
    title: "Get database detail",
    description: "Returns detail of one database of a hosting.",
    endpoint: "GET /v1/user/:id/hosting/:id/db/:id",
    inputSchema: { hostingId, databaseId: idString("Database ID.") },
    handler: (args, client) =>
      client.get(client.userPath(`/hosting/${hp(args)}/db/${pathSegment(str(args.databaseId), "databaseId")}`)),
  }),
];
