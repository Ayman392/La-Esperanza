import { z } from "zod";

export const OVERVIEW_RANGE_VALUES = [
  "today",
  "7d",
  "30d",
  "month",
  "all",
] as const;

export type OverviewRange = (typeof OVERVIEW_RANGE_VALUES)[number];

const optionalRangeSchema = z.preprocess(
  (value) =>
    typeof value === "string" && value.trim().length === 0 ? undefined : value,
  z.enum(OVERVIEW_RANGE_VALUES).default("30d"),
);

export const adminOverviewQuerySchema = z
  .object({
    range: optionalRangeSchema,
    disableRefresh: z.enum(["true", "false"]).optional(),
  })
  .strict();

export type AdminOverviewQuery = z.infer<typeof adminOverviewQuerySchema>;
