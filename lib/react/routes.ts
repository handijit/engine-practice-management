import type { SettingsSectionId } from "@handijitcom/app-kit/react";

/** The files' tabs: by their state, those who owe, the owners of animals, the groups. */
type ClientsTab =
  "active" | "prospect" | "passive" | "debtors" | "all" | "owners" | "groups";

type StaffTab = "working" | "left" | "all" | "branches" | "rules";
type ServicesTab = "services" | "packages" | "price-lists";
type InstitutionsTab = "institutions" | "coverage";
type FormsTab = "templates" | "measures" | "diagnoses" | "fields";
type CalendarTab = "calendar" | "places" | "rules" | "waitlist";
type PlansTab =
  | "draft"
  | "completed"
  | "presented"
  | "partial"
  | "running"
  | "postponed"
  | "all";
type FollowupsTab =
  | "all"
  | "control"
  | "documents"
  | "lapsed"
  | "plan"
  | "rules"
  // A reason of the sector's own.
  | `sector:${string}`;
type BillingTab =
  | "unpaid"
  | "instalments"
  | "payments"
  | "invoices"
  | "cash"
  | "expense-kinds"
  | "rules";
type LabWorkTab = "away" | "late" | "returned" | "all";
type ReceptionTab = "waiting" | "inside" | "done" | "all";
type StockTab =
  "products" | "critical" | "lots" | "receipts" | "usages" | "groups";
type PrivacyTab = "due" | "disposals" | "texts" | "rules";

/** Every screen of the program: one route per screen, a record's page carries its id. */
type Route =
  | { readonly view: "today" }
  | {
      readonly view: "calendar";
      readonly tab?: CalendarTab;
      readonly date?: string;
      /** Opens on the day it is, whatever day was looked at last. */
      readonly isToday?: true;
    }
  | { readonly view: "encounter"; readonly id: string; readonly tab?: string }
  | { readonly view: "clients"; readonly tab?: ClientsTab }
  | { readonly view: "client"; readonly id: string; readonly tab?: string }
  | {
      readonly view: "new-client";
      /** Whose animal it is, when it is added from their page. */
      readonly owner?: { readonly id: string; readonly name: string };
    }
  | { readonly view: "plans"; readonly tab?: PlansTab }
  | { readonly view: "plan"; readonly id: string; readonly tab?: string }
  | { readonly view: "owner"; readonly id: string; readonly tab?: string }
  | { readonly view: "institution"; readonly id: string; readonly tab?: string }
  | { readonly view: "procedure"; readonly id: string }
  | { readonly view: "form"; readonly id: string; readonly tab?: string }
  | {
      readonly view: "form-template";
      readonly id: string;
      readonly tab?: string;
    }
  | { readonly view: "employee"; readonly id: string; readonly tab?: string }
  | { readonly view: "service"; readonly id: string; readonly tab?: string }
  | { readonly view: "disposal"; readonly id: string }
  | { readonly view: "reception"; readonly tab?: ReceptionTab }
  | { readonly view: "labwork"; readonly tab?: LabWorkTab }
  | { readonly view: "stock"; readonly tab?: StockTab }
  | { readonly view: "product"; readonly id: string }
  | { readonly view: "goods"; readonly id: string }
  | {
      readonly view: "receive-goods";
      /** The product it was opened from: its line is there. */
      readonly product?: string;
    }
  | { readonly view: "stock-count" }
  | { readonly view: "followups"; readonly tab?: FollowupsTab }
  | { readonly view: "billing"; readonly tab?: BillingTab }
  | { readonly view: "invoice"; readonly id: string }
  | {
      readonly view: "institution-statement";
      readonly id?: string;
      /** "2026-12"; left out: the month before this one. */
      readonly month?: string;
    }
  | { readonly view: "day-end" }
  | { readonly view: "day-ends" }
  | { readonly view: "staff"; readonly tab?: StaffTab }
  | { readonly view: "commission" }
  | { readonly view: "commission-month"; readonly month?: string }
  | { readonly view: "services"; readonly tab?: ServicesTab }
  | { readonly view: "institutions"; readonly tab?: InstitutionsTab }
  | { readonly view: "forms"; readonly tab?: FormsTab }
  | { readonly view: "privacy"; readonly tab?: PrivacyTab }
  | { readonly view: "reports" }
  | { readonly view: "report"; readonly id: string }
  | { readonly view: "import" }
  | {
      readonly view: `sector:${string}`;
      /** One of its records, a page of its own; the section of a page is its `tab`. */
      readonly id?: string;
      readonly tab?: string;
    }
  | { readonly view: "settings"; readonly section?: SettingsSectionId };

/** The pages that are a form and nothing to read: a read-only program opens none of them. */
const isWriteRoute = (route: Route): boolean =>
  route.view === "new-client" ||
  route.view === "receive-goods" ||
  route.view === "stock-count" ||
  route.view === "day-end" ||
  // A month that was counted is read; without one the last month is counted.
  (route.view === "commission-month" && route.month === undefined);

export type {
  BillingTab,
  CalendarTab,
  ClientsTab,
  FollowupsTab,
  FormsTab,
  InstitutionsTab,
  LabWorkTab,
  PlansTab,
  PrivacyTab,
  ReceptionTab,
  Route,
  ServicesTab,
  StaffTab,
  StockTab,
};
export { isWriteRoute };
