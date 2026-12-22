import type { SettingsSectionId } from "@handijitcom/app-kit/react";

/** The files' tabs: by their state, those who owe, the owners of animals, the groups. */
type ClientsTab =
  "active" | "prospect" | "passive" | "debtors" | "all" | "owners" | "groups";

type StaffTab = "working" | "left" | "all" | "branches";
type ServicesTab = "services" | "packages" | "price-lists";
type InstitutionsTab = "institutions" | "coverage";
type FormsTab = "templates" | "measures" | "diagnoses" | "fields";
type CalendarTab = "calendar" | "places" | "rules" | "waitlist";
type PlansTab = "presented" | "partial" | "running" | "postponed" | "all";
type BillingTab =
  | "unpaid"
  | "instalments"
  | "payments"
  | "invoices"
  | "cash"
  | "expense-kinds"
  | "rules";
type PrivacyTab = "due" | "disposals" | "texts" | "rules";

/** Every screen of the program: one route per screen, a record's page carries its id. */
type Route =
  | { readonly view: "today" }
  | {
      readonly view: "calendar";
      readonly tab?: CalendarTab;
      readonly date?: string;
    }
  | { readonly view: "encounter"; readonly id: string }
  | { readonly view: "clients"; readonly tab?: ClientsTab }
  | { readonly view: "client"; readonly id: string; readonly tab?: string }
  | { readonly view: "new-client" }
  | { readonly view: "plans"; readonly tab?: PlansTab }
  | { readonly view: "plan"; readonly id: string; readonly tab?: string }
  | { readonly view: "owner"; readonly id: string; readonly tab?: string }
  | { readonly view: "institution"; readonly id: string; readonly tab?: string }
  | { readonly view: "procedure"; readonly id: string }
  | { readonly view: "form"; readonly id: string }
  | { readonly view: "form-template"; readonly id: string }
  | { readonly view: "employee"; readonly id: string }
  | { readonly view: "service"; readonly id: string }
  | { readonly view: "disposal"; readonly id: string }
  | { readonly view: "billing"; readonly tab?: BillingTab }
  | { readonly view: "invoice"; readonly id: string }
  | { readonly view: "institution-statement"; readonly id?: string }
  | { readonly view: "day-end" }
  | { readonly view: "day-ends" }
  | { readonly view: "staff"; readonly tab?: StaffTab }
  | { readonly view: "services"; readonly tab?: ServicesTab }
  | { readonly view: "institutions"; readonly tab?: InstitutionsTab }
  | { readonly view: "forms"; readonly tab?: FormsTab }
  | { readonly view: "privacy"; readonly tab?: PrivacyTab }
  | { readonly view: "reports" }
  | { readonly view: "report"; readonly id: string }
  | { readonly view: "import" }
  | { readonly view: "settings"; readonly section?: SettingsSectionId };

export type {
  BillingTab,
  CalendarTab,
  ClientsTab,
  FormsTab,
  InstitutionsTab,
  PlansTab,
  PrivacyTab,
  Route,
  ServicesTab,
  StaffTab,
};
