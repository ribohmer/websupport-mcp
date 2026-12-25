import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { WebSupportClient } from "./client.js";
import { WebSupportApiError, WebSupportConfigError } from "./errors.js";
import { policyFromEnv, selectTools, type ToolPolicy } from "./tools/registry.js";
import type { ToolDefinition } from "./tools/types.js";

export const SERVER_NAME = "websupport-mcp";
export const SERVER_VERSION = "0.1.0";

export interface CreateServerOptions {
  client?: WebSupportClient;
  policy?: ToolPolicy;
  env?: Record<string, string | undefined>;
}

export function formatToolError(err: unknown): string {
  if (err instanceof WebSupportApiError) {
    const body = err.body === undefined || err.body === null ? "" : `\nResponse: ${safeJson(err.body)}`;
    return `${err.message}${body}`;
  }
  if (err instanceof WebSupportConfigError) return err.message;
  return err instanceof Error ? err.message : String(err);
}

function safeJson(value: unknown): string {
  if (typeof value === "string") return value.length > 2000 ? value.slice(0, 2000) + "…" : value;
  try {
    const s = JSON.stringify(value);
    return s.length > 2000 ? s.slice(0, 2000) + "…" : s;
  } catch {
    return String(value);
  }
}

export async function runTool(tool: ToolDefinition, args: Record<string, unknown>, client: WebSupportClient): Promise<CallToolResult> {
  try {
    const result = await tool.handler(args ?? {}, client);
    if (tool.formatResult) return tool.formatResult(result, args ?? {});
    return {
      content: [{ type: "text", text: JSON.stringify(result ?? null, null, 2) }],
    };
  } catch (err) {
    return {
      isError: true,
      content: [{ type: "text", text: formatToolError(err) }],
    };
  }
}

function serverInstructions(policy: ToolPolicy): string {
  if (!policy.allowWrite && !policy.allowDestructive) {
    return "Read-only access to the WebSupport REST API. Write and destructive tools stay unregistered unless WEBSUPPORT_ALLOW_WRITE / WEBSUPPORT_ALLOW_DESTRUCTIVE are enabled.";
  }
  const parts = ["Access to the WebSupport REST API."];
  if (policy.allowWrite) parts.push("Write tools are enabled.");
  if (policy.allowWrite && policy.allowDestructive) {
    parts.push("Destructive tools are enabled and require confirm: true. Order create defaults to dryRun: true.");
  }
  return parts.join(" ");
}

export function createServer(options: CreateServerOptions = {}): { server: McpServer; tools: ToolDefinition[] } {
  const env = options.env ?? process.env;
  const client = options.client ?? new WebSupportClient({ env });
  const policy = options.policy ?? policyFromEnv(env);
  const tools = selectTools(policy);

  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION },
    {
      instructions: serverInstructions(policy),
    },
  );

  for (const tool of tools) {
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        inputSchema: tool.inputSchema,
        annotations: tool.annotations,
      },
      async (args: Record<string, unknown>) => runTool(tool, args, client),
    );
  }

  return { server, tools };
}
