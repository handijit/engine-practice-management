import type { LICENSE_SECTION } from "@handijitcom/app-kit/program-react";

/** Ayarlar's sections (ux/practice-management.md section 1.1). */
type SettingsSection =
  | "company"
  | "staff"
  | "services"
  | "institutions"
  | "forms"
  | "consents"
  | "retention"
  | "messages"
  | "import"
  | "sample"
  | "backup"
  | typeof LICENSE_SECTION;

/** The files' tabs: by their state, those who owe, the owners of animals, the groups. */
type ClientsTab =
  "active" | "prospect" | "passive" | "debtors" | "all" | "owners" | "groups";

/** Every screen of the program: one route per screen, a record's page carries its id. */
type Route =
  | { readonly view: "today" }
  | { readonly view: "clients"; readonly tab?: ClientsTab }
  | { readonly view: "client"; readonly id: string; readonly tab?: string }
  | { readonly view: "new-client" }
  | { readonly view: "owner"; readonly id: string; readonly tab?: string }
  | { readonly view: "institution"; readonly id: string; readonly tab?: string }
  | { readonly view: "procedure"; readonly id: string }
  | { readonly view: "form"; readonly id: string }
  | { readonly view: "form-template"; readonly id: string }
  | { readonly view: "employee"; readonly id: string }
  | { readonly view: "service"; readonly id: string }
  | { readonly view: "disposal"; readonly id: string }
  | { readonly view: "reports" }
  | { readonly view: "report"; readonly id: string }
  | { readonly view: "import" }
  | { readonly view: "settings"; readonly section?: SettingsSection };

export type { ClientsTab, Route, SettingsSection };
