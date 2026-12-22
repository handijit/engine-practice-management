import { SKILL_FIELDS, STAFF_FIELDS } from "@handijitcom/domain-employee";
import type { FieldIssue } from "@handijitcom/data";
import { defineRecord } from "@handijitcom/engine-kit";

const WEEKDAYS = Object.freeze([
  { value: "1", label: "Pazartesi" },
  { value: "2", label: "Salı" },
  { value: "3", label: "Çarşamba" },
  { value: "4", label: "Perşembe" },
  { value: "5", label: "Cuma" },
  { value: "6", label: "Cumartesi" },
  { value: "7", label: "Pazar" },
] as const);

type HoursRow = {
  readonly day: string;
  readonly start: string;
  readonly end: string;
};

/** Hours end after they start, and two of one day do not meet. */
const hoursIssues = (row: { readonly hours?: unknown }): FieldIssue[] => {
  const hours = [...(row.hours as readonly HoursRow[])].sort((a, b) =>
    `${a.day}${a.start}`.localeCompare(`${b.day}${b.start}`)
  );
  const isBroken = hours.some((each, index) => {
    const before = hours[index - 1];
    return (
      each.end <= each.start ||
      (before !== undefined &&
        before.day === each.day &&
        before.end > each.start)
    );
  });
  return isBroken
    ? [
        {
          field: "hours",
          message: "Bitiş başlangıçtan sonra olmalı; saatler üst üste gelmez.",
        },
      ]
    : [];
};

/** Uzman (`staff.employee`): domain-employee's card, and their hours in the plan. */
const EMPLOYEE = defineRecord({
  id: "employee",
  module: "staff",
  class: "main",
  channel: "staff.employee",
  terms: { one: "staff", many: "staff.plural" },
  fields: {
    name: STAFF_FIELDS.name,
    title: { ...STAFF_FIELDS.title, label: "Unvan" },
    skills: { ...STAFF_FIELDS.skills, label: { term: "branch" } },
    phone: STAFF_FIELDS.phone,
    hours: {
      kind: "rows",
      label: "Çalışma saatleri",
      maxRows: 21,
      columns: {
        day: {
          kind: "choice",
          label: "Gün",
          required: true,
          options: WEEKDAYS,
        },
        start: { kind: "time-of-day", label: "Başlangıç", required: true },
        end: { kind: "time-of-day", label: "Bitiş", required: true },
      },
    },
    hired_on: STAFF_FIELDS.hired_on,
    left_on: { ...STAFF_FIELDS.left_on, readOnly: true },
    note: STAFF_FIELDS.note,
    active: { ...STAFF_FIELDS.active, readOnly: true },
  },
  title: "name",
  rules: hoursIssues,
  list: {
    columns: [
      { field: "name" },
      { field: "title", sortable: false },
      { field: "phone", sortable: false, priority: 1 },
    ],
    defaultSort: { field: "name", direction: "asc" },
    filters: [
      { id: "active", label: "Çalışıyor", field: "active", kind: "boolean" },
    ],
  },
  import: {
    key: "name",
    headers: {
      name: ["personel", "hekim", "uzman", "ad soyad"],
      title: ["unvan", "görev"],
      phone: ["telefon", "cep"],
      hired_on: ["işe giriş", "başlama tarihi"],
    },
  },
  export: { columns: ["name", "title", "phone", "hired_on", "left_on"] },
  print: false,
});

/** Branş (`staff.skill`): what a person here is an expert of. */
const SKILL = defineRecord({
  id: "skill",
  module: "staff",
  class: "main",
  channel: "staff.skill",
  terms: { one: "branch", many: "branch.plural" },
  fields: { name: SKILL_FIELDS.name, active: SKILL_FIELDS.active },
  title: "name",
  list: {
    columns: [{ field: "name" }, { field: "active", sortable: false }],
    defaultSort: { field: "name", direction: "asc" },
    filters: [
      { id: "active", label: "Kullanımda", field: "active", kind: "boolean" },
    ],
  },
  import: false,
  export: false,
  print: false,
});

export { EMPLOYEE, SKILL, WEEKDAYS };
