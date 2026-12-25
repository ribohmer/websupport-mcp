import { pathSegment } from "../client.js";
import { defineReadTool, type ToolDefinition } from "./types.js";
import { idString, pick, statsInterval } from "./common.js";

const str = (v: unknown) => String(v);
const vpsId = idString("VPS ID or name.");
const vp = (args: Record<string, unknown>) => pathSegment(str(args.vpsId), "vpsId");

export const vpsTools: ToolDefinition[] = [
  defineReadTool({
    name: "websupport_vps_list",
    title: "List VPS servers",
    description: "Lists VPS servers of the account.",
    endpoint: "GET /v1/user/:id/vps",
    inputSchema: {},
    handler: (_args, client) => client.get(client.userPath("/vps")),
  }),
  defineReadTool({
    name: "websupport_vps_get",
    title: "Get VPS detail",
    description: "Returns VPS detail (status, IPs, reverse DNS, flavor) by ID or name.",
    endpoint: "GET /v1/user/:id/vps/:id-or-name",
    inputSchema: { vpsId },
    handler: (args, client) => client.get(client.userPath(`/vps/${vp(args)}`)),
  }),
  defineReadTool({
    name: "websupport_vps_snapshots_list",
    title: "List VPS snapshots",
    description: "Lists snapshots of a VPS (name, description, status, created).",
    endpoint: "GET /v1/user/:id/vps/:id-or-name/snapshot",
    inputSchema: { vpsId },
    handler: (args, client) => client.get(client.userPath(`/vps/${vp(args)}/snapshot`)),
  }),
  defineReadTool({
    name: "websupport_vps_cpu_stats",
    title: "Get VPS CPU and memory stats",
    description: "Returns CPU, memory and disk I/O statistics of a VPS, optionally for a chosen interval and length.",
    endpoint: "GET /v1/user/:id/vps/:id-or-name/cpu-stats",
    inputSchema: { vpsId, ...statsInterval },
    handler: (args, client) =>
      client.get(client.userPath(`/vps/${vp(args)}/cpu-stats`), pick(args, ["interval", "length"])),
  }),
  defineReadTool({
    name: "websupport_vps_traffic_stats",
    title: "Get VPS traffic stats",
    description: "Returns network traffic statistics of a VPS, optionally for a chosen interval and length.",
    endpoint: "GET /v1/user/:id/vps/:id-or-name/traffic-stats",
    inputSchema: { vpsId, ...statsInterval },
    handler: (args, client) =>
      client.get(client.userPath(`/vps/${vp(args)}/traffic-stats`), pick(args, ["interval", "length"])),
  }),
];
