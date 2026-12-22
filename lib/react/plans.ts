import type { StatusTone } from "@handijitcom/ui";

/** The colours of a plan, its items and its quotes (ux/practice-management.md section 2). */
const PLAN_TONES: Readonly<Record<string, StatusTone>> = {
  draft: "neutral",
  presented: "warning",
  partially_accepted: "warning",
  accepted: "info",
  in_progress: "info",
  completed: "success",
  declined: "neutral",
  superseded: "neutral",
};
const ITEM_TONES: Readonly<Record<string, StatusTone>> = {
  planned: "warning",
  accepted: "info",
  declined: "neutral",
  postponed: "warning",
  in_progress: "info",
  done: "success",
  cancelled: "neutral",
};
const QUOTE_TONES: Readonly<Record<string, StatusTone>> = {
  waiting: "warning",
  accepted: "success",
  rejected: "neutral",
  replaced: "neutral",
  expired: "danger",
};

export { ITEM_TONES, PLAN_TONES, QUOTE_TONES };
