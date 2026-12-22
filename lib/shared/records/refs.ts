/** The references more than one record holds, each written once. */
const CLIENT_REF = {
  kind: "ref",
  label: { term: "client" },
  record: "dossier",
  display: "name",
  table: "practice_client",
} as const;

const SERVICE_REF = {
  kind: "ref",
  label: { term: "service" },
  record: "service",
  display: "name",
  table: "practice_service",
} as const;

const STAFF_REF = {
  kind: "ref",
  label: { term: "staff" },
  record: "employee",
  display: "name",
  table: "employee_staff",
} as const;

const INSTITUTION_REF = {
  kind: "ref",
  label: { term: "institution" },
  record: "institution",
  display: "name",
  table: "party_account",
} as const;

export { CLIENT_REF, INSTITUTION_REF, SERVICE_REF, STAFF_REF };
