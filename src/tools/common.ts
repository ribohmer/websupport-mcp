import { z } from "zod";
import type { Query } from "../client.js";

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

/** Stats interval parameters documented for VPS cpu/traffic stats. */
export const statsInterval = {
  interval: z.enum(["day", "hour", "minute"]).optional().describe("Measurement interval: day, hour or minute."),
  length: z.number().int().min(1).optional().describe("Number of measurements to return."),
};

export const idString = (desc: string) =>
  z.union([z.string().min(1), z.number().int()]).transform(String).describe(desc);

export function pick(args: Record<string, unknown>, keys: readonly string[]): Query {
  const out: Query = {};
  for (const k of keys) if (args[k] !== undefined) out[k] = args[k] as Query[string];
  return out;
}
