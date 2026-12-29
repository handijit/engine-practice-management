import { debtorsReport } from "@handijitcom/domain-party";
import { cashDayReport } from "@handijitcom/domain-treasury";
import type { ReportDefinition, ReportGroup } from "@handijitcom/report";

import type { SectorFollowupKind } from "./followups";
import { daily, missed, occupancy } from "./reports/calendar";
import {
  diagnoses,
  entitlements,
  followups,
  planDecisions,
} from "./reports/care";
import type { Term } from "./reports/common";
import { consents, measurements, newClients } from "./reports/files";
import {
  commissions,
  institutions,
  labwork,
  lots,
  revenue,
  stock,
} from "./reports/money";

/** Raporlar's headings: the modules that have reports, in order. */
const REPORT_GROUPS: readonly ReportGroup[] = Object.freeze([
  { id: "dashboard", label: "Özet" },
  { id: "billing", label: "Para" },
  { id: "commission", label: "Hakediş" },
  { id: "calendar", label: "Takvim" },
  { id: "party", label: "Dosyalar" },
  { id: "plans", label: "Planlar ve haklar" },
  { id: "encounters", label: "Görüşmeler" },
  { id: "forms", label: "Ölçümler" },
  { id: "followups", label: "Takip" },
  { id: "stock", label: "Stok" },
  { id: "labwork", label: "Laboratuvar" },
  { id: "consent", label: "Aydınlatma ve rıza" },
]);

/**
 * The engine's reports (Raporlar) in the program's words: the screen, printout and Excel of each
 * come from its definition.
 */
const practiceReports = (
  term: Term,
  /** The sector's own reasons to call. */
  followupKinds: readonly SectorFollowupKind[] = [],
  /** The company's day, read each time a report is; today in Turkey when it is not said. */
  today?: () => string,
  /** The program's menu has a page for Hakediş; else its months are under Personel. */
  hasCommissionPage = true
): readonly ReportDefinition[] => [
  daily(term),
  cashDayReport({
    id: "cash-day",
    group: "billing",
    partyLabel: "Kimden",
    kinds: [{ id: "refund" }],
  }),
  revenue(term),
  debtorsReport({
    id: "debtors",
    group: "billing",
    partyLabel: "Kim",
    ...(today === undefined ? {} : { today }),
  }),
  institutions(term),
  commissions(term, hasCommissionPage),
  occupancy(term),
  missed(term),
  newClients(term),
  planDecisions(term),
  entitlements(term),
  diagnoses(term),
  measurements(term),
  followups(term, followupKinds),
  stock(term),
  lots(term),
  labwork(term),
  consents(term),
];

export { practiceReports, REPORT_GROUPS };
