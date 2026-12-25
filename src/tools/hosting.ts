import { z } from "zod";
import { pathSegment } from "../client.js";
import { defineDestructiveTool, defineReadTool, defineWriteTool, type ToolDefinition } from "./types.js";
import {
  confirmFlag,
  idString,
  pick,
  pickBody,
  requireConfirm,
  sizeStatsInterval,
  statsInterval,
  v1Pagination,
  v2Pagination,
} from "./common.js";

const str = (v: unknown) => String(v);
const hostingId = idString("Hosting ID or UUID (see websupport_hostings_list).");
const ftpService = idString(
  "Numeric Hosting Assignment service ID from websupport_services_list (e.g. where serviceName === \"Hosting Assignment\"). " +
    "Must be the Hosting Assignment ID, not the parent Hosting pack ID from websupport_hostings_list: " +
    "the parent pack ID returns HTTP 404 SupportHostingStorage model not found.",
);
const hp = (args: Record<string, unknown>) => pathSegment(str(args.hostingId), "hostingId");
const ftpPath = (args: Record<string, unknown>) =>
  `/v2/service/${pathSegment(str(args.service), "service")}/ftp-account`;

const DB_TYPES = [
  "mariadb114",
  "mariadb105",
  "mariadb103",
  "mysql80",
  "mysql57",
  "postgresql100",
  "postgresql14",
  "postgresql18",
] as const;

const ftpAccountFields = {
  login: z.string().min(1).optional().describe("FTP login, e.g. foo for foo.example.sk."),
  password: z.string().min(1).optional().describe("FTP password."),
  dir: z.string().optional().describe("Directory the account may access. Default /."),
  disabled: z.boolean().nullable().optional().describe("Deactivate the account when true."),
  ftpEnabled: z.boolean().nullable().optional().describe("Enable FTP. Default true."),
  sshEnabled: z.boolean().nullable().optional().describe("Enable SFTP."),
  countryCheck: z.boolean().nullable().optional().describe("Restrict access to selected countries."),
  ipCheck: z.boolean().nullable().optional().describe("Restrict access to selected IP addresses."),
  countries: z.array(z.string()).nullable().optional().describe("Allowed countries as ISO 3166-1 alpha-2 codes."),
  ips: z.array(z.string()).nullable().optional().describe("Allowed IPs, e.g. 1.2.3.4 or 1.2.3.0/24."),
  note: z.string().nullable().optional().describe("Optional note."),
};
const FTP_BODY_KEYS = [
  "login",
  "password",
  "dir",
  "disabled",
  "ftpEnabled",
  "sshEnabled",
  "countryCheck",
  "ipCheck",
  "countries",
  "ips",
  "note",
] as const;

const mailboxId = idString("Mailbox ID (see websupport_mailboxes_list).");
const domainId = idString("Domain ID of the mailbox (domainId from websupport_mailboxes_list or websupport_mailbox_get).");
const mailboxDomainPath = (args: Record<string, unknown>) =>
  `/hosting/${hp(args)}/domain/${pathSegment(str(args.domainId), "domainId")}/mailbox`;

const mailboxFields = {
  password: z.string().min(1).optional().describe("Mailbox password."),
  ipCheck: z.boolean().optional().describe("Restrict access to selected IP addresses. Default false."),
  ips: z.array(z.string()).optional().describe("Allowed IPs, e.g. 1.2.3.4 or 1.2.3.0/24."),
  countryCheck: z.boolean().optional().describe("Restrict access to selected countries. Default true on create."),
  countries: z.array(z.string()).optional().describe("Allowed countries as ISO 3166-1 alpha-2 codes, e.g. SK, CZ."),
  imapDisabled: z.boolean().optional().describe("Disable IMAP when true."),
  pop3Disabled: z.boolean().optional().describe("Disable POP3 when true."),
  note: z.string().optional().describe("Optional note."),
};
const MAILBOX_CREATE_KEYS = [
  "email",
  "password",
  "ipCheck",
  "ips",
  "countryCheck",
  "countries",
  "imapDisabled",
  "pop3Disabled",
  "note",
] as const;
const MAILBOX_UPDATE_KEYS = [
  "password",
  "ipCheck",
  "ips",
  "countryCheck",
  "countries",
  "imapDisabled",
  "pop3Disabled",
  "note",
] as const;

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
  defineReadTool({
    name: "websupport_database_users_list",
    title: "List database users",
    description: "Lists database users of a hosting (id, dbUser, domain, dbType).",
    endpoint: "GET /v1/user/:id/hosting/:id/dbusers",
    inputSchema: { hostingId },
    handler: (args, client) => client.get(client.userPath(`/hosting/${hp(args)}/dbusers`)),
  }),
  defineReadTool({
    name: "websupport_database_size_stats",
    title: "Get database size stats",
    description: "Returns database size history of one database, optionally for a chosen interval (day or hour) and length.",
    endpoint: "GET /v1/user/:id/hosting/:id/db/:id/size-stats",
    inputSchema: { hostingId, databaseId: idString("Database ID."), ...sizeStatsInterval },
    handler: (args, client) =>
      client.get(
        client.userPath(`/hosting/${hp(args)}/db/${pathSegment(str(args.databaseId), "databaseId")}/size-stats`),
        pick(args, ["interval", "length"]),
      ),
  }),
  defineReadTool({
    name: "websupport_database_cpu_stats",
    title: "Get database CPU stats",
    description:
      "Returns database CPU and query statistics of one database, optionally for a chosen interval (day, hour or minute) and length.",
    endpoint: "GET /v1/user/:id/hosting/:id/db/:id/cpu-stats",
    inputSchema: { hostingId, databaseId: idString("Database ID."), ...statsInterval },
    handler: (args, client) =>
      client.get(
        client.userPath(`/hosting/${hp(args)}/db/${pathSegment(str(args.databaseId), "databaseId")}/cpu-stats`),
        pick(args, ["interval", "length"]),
      ),
  }),
  defineReadTool({
    name: "websupport_mailboxes_list",
    title: "List mailboxes",
    description: "Lists mailboxes of a hosting (id, email, domain, domainId, IMAP/POP3 and access flags). Passwords are not returned.",
    endpoint: "GET /v1/user/:id/hosting/:id/mailbox",
    inputSchema: { hostingId },
    handler: (args, client) => client.get(client.userPath(`/hosting/${hp(args)}/mailbox`)),
  }),
  defineReadTool({
    name: "websupport_mailbox_get",
    title: "Get mailbox detail",
    description: "Returns detail of one mailbox of a hosting. The password is not returned.",
    endpoint: "GET /v1/user/:id/hosting/:id/mailbox/:id",
    inputSchema: { hostingId, mailboxId },
    handler: (args, client) =>
      client.get(client.userPath(`/hosting/${hp(args)}/mailbox/${pathSegment(str(args.mailboxId), "mailboxId")}`)),
  }),
  defineReadTool({
    name: "websupport_mail_size_stats",
    title: "Get hosting mail size stats",
    description:
      "Returns email size history of a hosting (all domains), optionally for a chosen interval (day or hour) and length.",
    endpoint: "GET /v1/user/:id/hosting/:id/mail/size-stats",
    inputSchema: { hostingId, ...sizeStatsInterval },
    handler: (args, client) =>
      client.get(client.userPath(`/hosting/${hp(args)}/mail/size-stats`), pick(args, ["interval", "length"])),
  }),
  defineReadTool({
    name: "websupport_mail_domain_size_stats",
    title: "Get domain mail size stats",
    description:
      "Returns email size history of one domain on a hosting, optionally for a chosen interval (day or hour) and length.",
    endpoint: "GET /v1/user/:id/hosting/:id/mail/:domain/size-stats",
    inputSchema: {
      hostingId,
      domain: z.string().min(1).describe("Domain name, e.g. example.sk."),
      ...sizeStatsInterval,
    },
    handler: (args, client) =>
      client.get(
        client.userPath(`/hosting/${hp(args)}/mail/${pathSegment(str(args.domain), "domain")}/size-stats`),
        pick(args, ["interval", "length"]),
      ),
  }),
  defineWriteTool({
    name: "websupport_database_create",
    title: "Create database",
    description:
      "Creates a database on a hosting (v1). dbPassword is required when creating a new database user and must be omitted when assigning an existing user.",
    endpoint: "POST /v1/user/:id/hosting/:id/db",
    annotations: { idempotentHint: false },
    inputSchema: {
      hostingId,
      domain: z.string().min(1).describe("Domain on the selected hosting (sometimes optional per the API)."),
      dbName: z.string().min(1).describe("Database name."),
      dbUser: z.string().min(1).describe("Database user."),
      dbPassword: z.string().min(1).optional().describe("Password required when creating a new user."),
      dbType: z.enum(DB_TYPES).describe("Database engine."),
      defaultCollation: z.string().min(1).describe("Default character encoding, e.g. utf8_general_ci."),
      note: z.string().optional().describe("Optional note."),
    },
    handler: (args, client) =>
      client.post(
        client.userPath(`/hosting/${hp(args)}/db`),
        pickBody(args, ["domain", "dbName", "dbUser", "dbPassword", "dbType", "defaultCollation", "note"]),
      ),
  }),
  defineDestructiveTool({
    name: "websupport_database_delete",
    title: "Delete database",
    description: "Deletes a database of a hosting (v1). Requires confirm: true.",
    endpoint: "DELETE /v1/user/:id/hosting/:id/db/:id",
    annotations: { idempotentHint: true },
    inputSchema: {
      hostingId,
      databaseId: idString("Database ID."),
      confirm: confirmFlag,
    },
    handler: (args, client) => {
      requireConfirm(args, "websupport_database_delete");
      return client.delete(client.userPath(`/hosting/${hp(args)}/db/${pathSegment(str(args.databaseId), "databaseId")}`));
    },
  }),
  defineWriteTool({
    name: "websupport_ftp_account_create",
    title: "Create FTP account (v2)",
    description:
      "Creates an FTP account on a hosting service (v2). `service` is the numeric Hosting Assignment ID. Successful creates return HTTP 204.",
    endpoint: "POST /v2/service/{service}/ftp-account",
    annotations: { idempotentHint: false },
    inputSchema: {
      service: ftpService,
      ...ftpAccountFields,
      login: z.string().min(1).describe("FTP login, e.g. foo for foo.example.sk."),
      password: z.string().min(1).describe("FTP password."),
    },
    handler: (args, client) => client.post(ftpPath(args), pickBody(args, FTP_BODY_KEYS)),
  }),
  defineWriteTool({
    name: "websupport_ftp_account_update",
    title: "Update FTP account (v2)",
    description:
      "Updates an existing FTP account (v2). `service` is the numeric Hosting Assignment ID. Successful updates return HTTP 204.",
    endpoint: "PUT /v2/service/{service}/ftp-account/{ftpAccount}",
    annotations: { idempotentHint: true },
    inputSchema: {
      service: ftpService,
      ftpAccount: idString("FTP account ID."),
      ...ftpAccountFields,
    },
    handler: (args, client) =>
      client.put(
        `${ftpPath(args)}/${pathSegment(str(args.ftpAccount), "ftpAccount")}`,
        pickBody(args, FTP_BODY_KEYS),
      ),
  }),
  defineDestructiveTool({
    name: "websupport_ftp_account_delete",
    title: "Delete FTP account (v2)",
    description:
      "Deletes an FTP account (v2). Requires confirm: true. `service` is the numeric Hosting Assignment ID. Successful deletes return HTTP 204.",
    endpoint: "DELETE /v2/service/{service}/ftp-account/{ftpAccount}",
    annotations: { idempotentHint: true },
    inputSchema: {
      service: ftpService,
      ftpAccount: idString("FTP account ID."),
      confirm: confirmFlag,
    },
    handler: (args, client) => {
      requireConfirm(args, "websupport_ftp_account_delete");
      return client.delete(`${ftpPath(args)}/${pathSegment(str(args.ftpAccount), "ftpAccount")}`);
    },
  }),
  defineWriteTool({
    name: "websupport_mailbox_create",
    title: "Create mailbox",
    description:
      "Creates a mailbox on a hosting domain (v1 POST). `email` is the local part only, e.g. foo for foo@example.sk. `domainId` is the numeric domain ID from the mailbox listing.",
    endpoint: "POST /v1/user/:id/hosting/:id/domain/:id/mailbox",
    annotations: { idempotentHint: false },
    inputSchema: {
      hostingId,
      domainId,
      ...mailboxFields,
      email: z.string().min(1).describe("Mailbox local part, e.g. foo for foo@example.sk."),
      password: z.string().min(1).describe("Mailbox password."),
    },
    handler: (args, client) =>
      client.post(client.userPath(mailboxDomainPath(args)), pickBody(args, MAILBOX_CREATE_KEYS)),
  }),
  defineWriteTool({
    name: "websupport_mailbox_update",
    title: "Update mailbox",
    description:
      "Updates an existing mailbox (v1 POST, not PUT). `domainId` is the numeric domain ID from the mailbox listing.",
    endpoint: "POST /v1/user/:id/hosting/:id/domain/:id/mailbox/:id",
    annotations: { idempotentHint: true },
    inputSchema: {
      hostingId,
      domainId,
      mailboxId,
      ...mailboxFields,
    },
    handler: (args, client) =>
      client.post(
        client.userPath(`${mailboxDomainPath(args)}/${pathSegment(str(args.mailboxId), "mailboxId")}`),
        pickBody(args, MAILBOX_UPDATE_KEYS),
      ),
  }),
  defineDestructiveTool({
    name: "websupport_mailbox_delete",
    title: "Delete mailbox",
    description: "Deletes a mailbox of a hosting domain (v1 DELETE). Requires confirm: true.",
    endpoint: "DELETE /v1/user/:id/hosting/:id/domain/:id/mailbox/:id",
    annotations: { idempotentHint: true },
    inputSchema: {
      hostingId,
      domainId,
      mailboxId,
      confirm: confirmFlag,
    },
    handler: (args, client) => {
      requireConfirm(args, "websupport_mailbox_delete");
      return client.delete(
        client.userPath(`${mailboxDomainPath(args)}/${pathSegment(str(args.mailboxId), "mailboxId")}`),
      );
    },
  }),
];
