import type { ZodRawShape } from "zod";
import type { WebSupportClient } from "../client.js";

/**
 * Risk tier of a tool.
 * - `read`:        no side effects on the account (Wave 1 contains only these).
 * - `write`:       creates or modifies resources.
 * - `destructive`: deletes or irreversibly overwrites resources.
 */
export type RiskTier = "read" | "write" | "destructive";

export interface ToolAnnotations {
  title?: string;
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
  openWorldHint?: boolean;
}

export interface ToolDefinition<Shape extends ZodRawShape = ZodRawShape> {
  name: string;
  title: string;
  description: string;
  /** HTTP method + path template, for documentation and tests. */
  endpoint: string;
  risk: RiskTier;
  inputSchema: Shape;
  annotations: ToolAnnotations;
  handler: (args: Record<string, unknown>, client: WebSupportClient) => Promise<unknown>;
}

export const READ_ONLY_ANNOTATIONS: ToolAnnotations = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: true,
};

/** Helper that pins Wave 1 tools to the read tier and read-only annotations. */
export function defineReadTool<Shape extends ZodRawShape>(
  def: Omit<ToolDefinition<Shape>, "risk" | "annotations"> & { annotations?: ToolAnnotations },
): ToolDefinition<Shape> {
  return {
    ...def,
    risk: "read",
    annotations: { title: def.title, ...READ_ONLY_ANNOTATIONS, ...def.annotations },
  };
}
