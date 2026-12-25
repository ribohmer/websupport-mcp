import type { ToolDefinition, RiskTier } from "./types.js";
import { accountTools, domainTools } from "./account.js";
import { dnsTools } from "./dns.js";
import { hostingTools } from "./hosting.js";
import { vpsTools } from "./vps.js";

/** Every tool the server knows about, regardless of policy. Wave 1: read-only tools only. */
export const ALL_TOOLS: readonly ToolDefinition[] = [
  ...accountTools,
  ...domainTools,
  ...dnsTools,
  ...hostingTools,
  ...vpsTools,
];

export interface ToolPolicy {
  /** Register write tools. Env: WEBSUPPORT_ALLOW_WRITE=1. Unused in Wave 1. */
  allowWrite: boolean;
  /** Register destructive tools. Env: WEBSUPPORT_ALLOW_DESTRUCTIVE=1. Unused in Wave 1. */
  allowDestructive: boolean;
}

const truthy = (v: string | undefined) => v !== undefined && ["1", "true", "yes", "on"].includes(v.trim().toLowerCase());

export function policyFromEnv(env: Record<string, string | undefined> = process.env): ToolPolicy {
  return {
    allowWrite: truthy(env.WEBSUPPORT_ALLOW_WRITE),
    allowDestructive: truthy(env.WEBSUPPORT_ALLOW_DESTRUCTIVE),
  };
}

export const READ_ONLY_POLICY: ToolPolicy = { allowWrite: false, allowDestructive: false };

/**
 * Gating happens at registration time: a tool whose tier is not enabled is never registered,
 * so it does not appear in tools/list and cannot be called.
 * Destructive tools additionally require writes to be enabled.
 */
export function isToolAllowed(tool: Pick<ToolDefinition, "risk">, policy: ToolPolicy): boolean {
  const tier: RiskTier = tool.risk;
  if (tier === "read") return true;
  if (tier === "write") return policy.allowWrite;
  return policy.allowWrite && policy.allowDestructive;
}

export function selectTools(policy: ToolPolicy, tools: readonly ToolDefinition[] = ALL_TOOLS): ToolDefinition[] {
  const seen = new Set<string>();
  for (const t of tools) {
    if (seen.has(t.name)) throw new Error(`Duplicate tool name: ${t.name}`);
    seen.add(t.name);
  }
  return tools.filter((t) => isToolAllowed(t, policy));
}
