import { z } from "zod";
import { pathSegment } from "../client.js";
import { defineDestructiveTool, defineReadTool, defineWriteTool, type ToolDefinition } from "./types.js";
import { confirmFlag, idString, pick, requireConfirm, statsInterval } from "./common.js";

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
  defineDestructiveTool({
    name: "websupport_vps_reboot",
    title: "Reboot VPS",
    description: "Soft-reboots a VPS (v1 PUT). Requires confirm: true. This interrupts the running server.",
    endpoint: "PUT /v1/user/:id/vps/:id-or-name/reboot",
    annotations: { idempotentHint: false },
    inputSchema: { vpsId, confirm: confirmFlag },
    handler: (args, client) => {
      requireConfirm(args, "websupport_vps_reboot");
      return client.put(client.userPath(`/vps/${vp(args)}/reboot`));
    },
  }),
  defineWriteTool({
    name: "websupport_vps_snapshot_create",
    title: "Create VPS snapshot",
    description:
      "Saves the current state of a VPS into a snapshot (v1 POST). Shut the server off first when possible; otherwise snapshot consistency is not guaranteed.",
    endpoint: "POST /v1/user/:id/vps/:id-or-name/snapshot",
    annotations: { idempotentHint: false },
    inputSchema: {
      vpsId,
      description: z.string().optional().describe("Optional snapshot description."),
    },
    handler: (args, client) => {
      const body = args.description !== undefined ? { description: args.description } : {};
      return client.post(client.userPath(`/vps/${vp(args)}/snapshot`), body);
    },
  }),
  defineDestructiveTool({
    name: "websupport_vps_snapshot_restore",
    title: "Restore VPS from snapshot",
    description:
      "Rolls a VPS back to the named snapshot (v1 POST). Requires confirm: true. This overwrites the current VPS state. Successful restores return HTTP 204.",
    endpoint: "POST /v1/user/:id/vps/:id-or-name/snapshot/:snapshot-name",
    annotations: { idempotentHint: false },
    inputSchema: {
      vpsId,
      snapshotName: z.string().min(1).describe("Snapshot name from websupport_vps_snapshots_list."),
      confirm: confirmFlag,
    },
    handler: (args, client) => {
      requireConfirm(args, "websupport_vps_snapshot_restore");
      return client.post(
        client.userPath(`/vps/${vp(args)}/snapshot/${pathSegment(str(args.snapshotName), "snapshotName")}`),
      );
    },
  }),
  defineDestructiveTool({
    name: "websupport_vps_snapshot_delete",
    title: "Delete VPS snapshot",
    description: "Deletes a VPS snapshot (v1 DELETE). Requires confirm: true. Successful deletes return HTTP 204.",
    endpoint: "DELETE /v1/user/:id/vps/:id-or-name/snapshot/:snapshot-name",
    annotations: { idempotentHint: true },
    inputSchema: {
      vpsId,
      snapshotName: z.string().min(1).describe("Snapshot name from websupport_vps_snapshots_list."),
      confirm: confirmFlag,
    },
    handler: (args, client) => {
      requireConfirm(args, "websupport_vps_snapshot_delete");
      return client.delete(
        client.userPath(`/vps/${vp(args)}/snapshot/${pathSegment(str(args.snapshotName), "snapshotName")}`),
      );
    },
  }),
];
