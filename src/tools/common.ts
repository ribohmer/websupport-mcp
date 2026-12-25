import { z } from "zod";
import type { Query } from "../client.js";
import { WebSupportConfigError } from "../errors.js";

/** v1 pagination: `page` and `pagesize` (default page size is unlimited). */
export const v1Pagination = {
  page: z.number().int().min(1).optional().describe("Page number (1-based)."),
  pagesize: z.number().int().min(1).optional().describe("Items per page. Default: unlimited."),
};

/** v2 pagination: `page`, `rowsPerPage`, `sortBy`, `descending`. */
export const v2Pagination = {
  page: z.number().int().min(1).optional().describe("Page number (1-based)."),
  rowsPerPage: z.number().int().min(1).optional().describe("Rows per page."),
  sortBy: z.string().min(1).optional().describe("Field to sort by."),
  descending: z.boolean().optional().describe("Sort descending when true."),
};

/** Stats interval parameters documented for VPS cpu/traffic stats and database CPU stats. */
export const statsInterval = {
  interval: z.enum(["day", "hour", "minute"]).optional().describe("Measurement interval: day, hour or minute."),
  length: z.number().int().min(1).optional().describe("Number of measurements to return."),
};

/** Size-history interval documented for mail size and database size stats (`day` or `hour` only). */
export const sizeStatsInterval = {
  interval: z.enum(["day", "hour"]).optional().describe("Measurement interval: day or hour."),
  length: z.number().int().min(1).optional().describe("Number of measurements to return."),
};

export const idString = (desc: string) =>
  z.union([z.string().min(1), z.number().int()]).transform(String).describe(desc);

export function pick(args: Record<string, unknown>, keys: readonly string[]): Query {
  const out: Query = {};
  for (const k of keys) if (args[k] !== undefined) out[k] = args[k] as Query[string];
  return out;
}

/** Copies defined keys into a JSON request body. */
export function pickBody(args: Record<string, unknown>, keys: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of keys) if (args[k] !== undefined) out[k] = args[k];
  return out;
}

/** Required on every destructive tool. Handler still checks the value is `true`. */
export const confirmFlag = z
  .boolean()
  .describe("Must be true to execute this destructive action. The call is refused otherwise.");

/** Optional confirm used by order create: required only when `dryRun` is false. */
export const optionalConfirmFlag = z
  .boolean()
  .optional()
  .describe("Must be true to place a real (non-dry-run) order. Ignored when dryRun is true.");

/** Refuses a destructive call unless `confirm` is exactly `true`. Does not perform I/O. */
export function requireConfirm(args: Record<string, unknown>, action: string): void {
  if (args.confirm !== true) {
    throw new WebSupportConfigError(
      `Refusing ${action}: pass confirm: true to execute this destructive operation.`,
    );
  }
}
