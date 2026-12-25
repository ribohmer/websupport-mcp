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

export function createServer(options: CreateServerOptions = {}): { server: McpServer; tools: ToolDefinition[] } {
  const env = options.env ?? process.env;
  const client = options.client ?? new WebSupportClient({ env });
  const policy = options.policy ?? policyFromEnv(env);
  const tools = selectTools(policy);

  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION },
    {
      instructions:
        "Read-only access to the WebSupport REST API. Wave 1 exposes only read tools; no tool modifies the account.",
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
