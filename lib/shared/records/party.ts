import { contactFields, contactFilters } from "@handijitcom/domain-party";
import { defineRecord } from "@handijitcom/engine-kit";
import type { FieldMap } from "@handijitcom/engine-kit";

import { omit } from "../omit";

const SEXES = Object.freeze([
  { value: "female", label: "Kadın" },
  { value: "male", label: "Erkek" },
  { value: "other", label: "Diğer" },
  { value: "unknown", label: "Belirtilmedi" },
] as const);

const ANIMAL_SEXES = Object.freeze([
  { value: "female", label: "Dişi" },
  { value: "male", label: "Erkek" },
  { value: "unknown", label: "Bilinmiyor" },
] as const);

const ANIMAL_SPECIES = Object.freeze([
  { value: "cat", label: "Kedi" },
  { value: "dog", label: "Köpek" },
  { value: "bird", label: "Kuş" },
  { value: "rabbit", label: "Tavşan" },
  { value: "rodent", label: "Kemirgen" },
  { value: "reptile", label: "Sürüngen" },
  { value: "horse", label: "At" },
  { value: "other", label: "Diğer" },
] as const);

const NEUTERED = Object.freeze([
  { value: "yes", label: "Kısır" },
  { value: "no", label: "Kısır değil" },
  { value: "unknown", label: "Bilinmiyor" },
] as const);

const CLIENT_STATUSES = Object.freeze([
  { value: "active", label: "Aktif" },
  { value: "prospect", label: "Ön kayıt" },
  { value: "passive", label: "Pasif" },
  { value: "deceased", label: "Vefat etti" },
] as const);

const INSTITUTION_KINDS = Object.freeze([
  { value: "insurance", label: "Sigorta" },
  { value: "company", label: "Firma" },
  { value: "public", label: "Kamu kurumu" },
  { value: "association", label: "Dernek ya da vakıf" },
  { value: "supplier", label: "Tedarikçi" },
  { value: "laboratory", label: "Laboratuvar" },
  { value: "other", label: "Diğer" },
] as const);

/** A relative's bond as the program names it; `domain-party` keeps the code. */
const RELATION_KINDS = Object.freeze([
  { value: "parent", label: "Anne ya da baba" },
  { value: "guardian", label: "Vasi" },
  { value: "spouse", label: "Eş" },
  { value: "relative", label: "Akraba" },
  { value: "companion", label: "Refakatçi" },
  { value: "other", label: "Diğer" },
] as const);

const GROUP_KINDS = Object.freeze([
  { value: "couple", label: "Çift" },
  { value: "family", label: "Aile" },
  { value: "group", label: "Grup" },
] as const);

/** The file's own fields, a person's and an animal's alike. */
const FILE_FIELDS = {
  file_no: {
    kind: "text",
    label: "Dosya no",
    maxLength: 30,
    search: true,
    help: "Boş bırakırsanız sıradaki numara verilir.",
  },
  client_status: {
    kind: "choice",
    label: "Durum",
    required: true,
    default: "active",
    options: CLIENT_STATUSES,
  },
  source_channel: {
    kind: "text",
    label: "Nereden geldi",
    maxLength: 60,
  },
  alert_note: {
    kind: "text",
    label: "Uyarı notu",
    multiline: true,
    maxLength: 500,
    help: "Alerji gibi her açılışta görülmesi gereken bilgi.",
  },
  primary_staff: {
    kind: "ref",
    label: { term: "staff" },
    record: "employee",
    display: "name",
    table: "employee_staff",
  },
  last_visit: { kind: "date", label: "Son geliş", readOnly: true },
} as const satisfies FieldMap;

const FILE_FILTERS = [
  {
    id: "status",
    label: "Durum",
    field: "client_status",
    kind: "choice",
  },
  {
    id: "staff",
    label: { term: "staff" },
    field: "primary_staff",
    kind: "ref",
  },
] as const;

const person = omit(
  contactFields({
    kinds: [{ value: "person", label: { term: "client" } }],
    person: true,
  }),
  "kind",
  "source",
  "preferred_channel",
  "person_no",
  "card_no",
  "qr_code"
);

/**
 * A person's file (`party.client`): domain-party's contact with its TRY account, and
 * `practice_client` beside it. The record's id is the file's (`practice_client.id`).
 */
const CLIENT = defineRecord({
  id: "client",
  module: "party",
  class: "main",
  channel: "party.client",
  terms: { one: "client", many: "client.plural" },
  fields: {
    ...person,
    sex: {
      kind: "choice",
      label: "Cinsiyet",
      required: true,
      default: "unknown",
      options: SEXES,
    },
    ...FILE_FIELDS,
  } as FieldMap,
  title: "name",
  list: {
    columns: [
      { field: "name" },
      { field: "phone" },
      { field: "balance" },
      { field: "last_visit", sortable: false },
      { field: "client_status" },
      { field: "primary_staff", sortable: false },
      { field: "file_no" },
    ],
    defaultSort: { field: "name", direction: "asc" },
    filters: [...FILE_FILTERS, ...contactFilters(["debtor", "overdue"])],
  },
  import: {
    duplicates: ["tax_number", "phone"],
    headers: {
      name: ["hasta", "hasta adı", "danışan", "öğrenci", "ad soyad", "isim"],
      phone: ["telefon", "cep", "cep telefonu", "gsm"],
      tax_number: ["tckn", "tc", "tc kimlik no", "kimlik no"],
      birth_date: ["doğum günü", "doğum tarihi"],
      file_no: ["dosya", "dosya no", "protokol no", "hasta no"],
      opening_balance: ["borç", "bakiye", "önceki borcu"],
      alert_note: ["uyarı", "alerji", "not"],
    },
  },
  export: {
    columns: [
      "file_no",
      "name",
      "tax_number",
      "birth_date",
      "sex",
      "phone",
      "email",
      "address",
      "district",
      "city",
      "client_status",
      "source_channel",
      "alert_note",
      "balance",
    ],
  },
  print: false,
});

/** An animal's file (`party.animal`): the engine's own record; its owner is a card. */
const ANIMAL = defineRecord({
  id: "animal",
  module: "party",
  class: "main",
  channel: "party.animal",
  terms: { one: "animal", many: "animal.plural" },
  fields: {
    name: {
      kind: "text",
      label: "Adı",
      required: true,
      maxLength: 120,
      search: true,
    },
    owner: {
      kind: "ref",
      label: { term: "owner" },
      record: "owner",
      display: "name",
      table: "party_contact",
      required: true,
    },
    owner_name: {
      kind: "text",
      label: { term: "owner" },
      readOnly: true,
    },
    owner_phone: { kind: "phone", label: "Telefon", readOnly: true },
    balance: {
      kind: "number",
      label: "Sahibinin borcu",
      scale: "kurus",
      readOnly: true,
    },
    species: { kind: "choice", label: "Tür", options: ANIMAL_SPECIES },
    breed: { kind: "text", label: "Irk", maxLength: 60 },
    birth_date: { kind: "date", label: "Doğum tarihi" },
    sex: {
      kind: "choice",
      label: "Cinsiyet",
      required: true,
      default: "unknown",
      options: ANIMAL_SEXES,
    },
    neutered: {
      kind: "choice",
      label: "Kısırlık",
      required: true,
      default: "unknown",
      options: NEUTERED,
    },
    color: { kind: "text", label: "Renk", maxLength: 60 },
    microchip: {
      kind: "code",
      label: "Mikroçip no",
      maxLength: 30,
      search: true,
    },
    passport_no: {
      kind: "text",
      label: "Pasaport no",
      maxLength: 30,
      search: true,
    },
    ...FILE_FIELDS,
    alert_note: { ...FILE_FIELDS.alert_note, label: "Alerji ve uyarı" },
  } as FieldMap,
  title: "name",
  list: {
    columns: [
      { field: "name" },
      { field: "owner" },
      { field: "owner_phone", sortable: false },
      { field: "species" },
      { field: "breed" },
      { field: "balance", sortable: false },
      { field: "last_visit", sortable: false },
      { field: "client_status" },
      { field: "primary_staff", sortable: false },
      { field: "file_no" },
    ],
    defaultSort: { field: "name", direction: "asc" },
    filters: [
      ...FILE_FILTERS,
      { id: "species", label: "Tür", field: "species", kind: "choice" },
      { id: "owner", label: { term: "owner" }, field: "owner", kind: "ref" },
    ],
  },
  import: {
    duplicates: ["microchip"],
    headers: {
      name: ["hayvan", "hayvan adı", "ad"],
      owner: ["sahip", "sahibi", "sahip adı"],
      species: ["tür", "türü", "hayvan türü"],
      breed: ["ırk", "ırkı", "cins"],
      neutered: ["kısır", "kısırlaştırma", "kısırlık durumu"],
      color: ["renk", "rengi"],
      microchip: ["çip", "çip no", "mikroçip", "mikroçip numarası"],
      passport_no: ["pasaport", "pasaport numarası"],
      birth_date: ["doğum tarihi"],
      file_no: ["dosya no", "protokol no"],
      alert_note: ["uyarı", "alerji", "not"],
    },
  },
  export: {
    columns: [
      "file_no",
      "name",
      "owner",
      "owner_phone",
      "species",
      "breed",
      "birth_date",
      "sex",
      "neutered",
      "color",
      "microchip",
      "passport_no",
      "client_status",
      "alert_note",
    ],
  },
  print: false,
});

/** An animal's owner (`party.owner`): the card that pays and answers for it. */
const OWNER = defineRecord({
  id: "owner",
  module: "party",
  class: "main",
  channel: "party.owner",
  terms: { one: "owner", many: "owner.plural" },
  fields: {
    ...omit(
      contactFields({ kinds: [{ value: "owner", label: { term: "owner" } }] }),
      "kind",
      "source",
      "preferred_channel"
    ),
    // Not "Ad": in a clinic's one list that column is the animal's.
    name: {
      kind: "text",
      label: "Ad soyad",
      required: true,
      maxLength: 200,
      search: true,
    },
    animals: {
      kind: "integer",
      label: { term: "animal.plural" },
      readOnly: true,
    },
    /** The account their animals' work is written to. */
    account: { kind: "text", label: "Hesap", readOnly: true },
  } as FieldMap,
  title: "name",
  list: {
    columns: [
      { field: "name" },
      { field: "animals", sortable: false },
      { field: "phone" },
      { field: "balance" },
    ],
    defaultSort: { field: "name", direction: "asc" },
    filters: contactFilters(["debtor", "overdue"]),
  },
  import: {
    duplicates: ["phone"],
    headers: {
      name: ["sahip", "sahibi", "sahip adı", "ad soyad", "isim"],
      phone: [
        "telefon",
        "cep",
        "cep telefonu",
        "gsm",
        "sahip telefonu",
        "sahibin telefonu",
      ],
      opening_balance: ["borç", "bakiye", "önceki borcu"],
    },
  },
  export: {
    columns: [
      "name",
      "phone",
      "email",
      "address",
      "district",
      "city",
      "balance",
    ],
  },
  print: false,
});

/**
 * Every file, a person's or an animal's (`party.dossier`): what the records that hang on a file
 * (a coverage, a group, a consent) choose from. Read only; the files' own records write.
 */
const DOSSIER = defineRecord({
  id: "dossier",
  module: "party",
  class: "main",
  channel: "party.dossier",
  terms: { one: "dossier", many: "dossier.plural" },
  fields: {
    name: { kind: "text", label: "Adı", readOnly: true, search: true },
    file_no: { kind: "text", label: "Dosya no", readOnly: true, search: true },
    client_kind: {
      kind: "choice",
      label: "Tür",
      readOnly: true,
      options: [
        { value: "person", label: { term: "client" } },
        { value: "animal", label: { term: "animal" } },
      ],
    },
    owner_name: { kind: "text", label: { term: "owner" }, readOnly: true },
  },
  title: "name",
  list: {
    columns: [
      { field: "name" },
      { field: "file_no", priority: 1 },
      { field: "owner_name", priority: 2, sortable: false },
    ],
    defaultSort: { field: "name", direction: "asc" },
    filters: [],
  },
  import: false,
  export: false,
  print: false,
});

const dossier = {
  kind: "ref",
  label: { term: "client" },
  record: "dossier",
  display: "name",
  table: "practice_client",
  required: true,
} as const;

const YES_NO = { kind: "boolean", default: false } as const;

/** Yakın (`party.relation`): domain-party's bond between two cards, and the relative's card. */
const RELATION = defineRecord({
  id: "relation",
  module: "party",
  class: "main",
  channel: "party.relation",
  terms: { one: "relation", many: "relation.plural" },
  fields: {
    client: dossier,
    name: { kind: "text", label: "Ad soyad", required: true, maxLength: 200 },
    phone: { kind: "phone", label: "Telefon" },
    relation_kind: {
      kind: "choice",
      label: "Yakınlığı",
      required: true,
      default: "parent",
      options: RELATION_KINDS,
    },
    can_be_informed: { ...YES_NO, label: "Bilgi alabilir" },
    can_consent: {
      ...YES_NO,
      label: "Rıza verebilir",
      help: "Çocuk ya da kısıtlı adına rızayı veli ya da vasi verir.",
    },
    is_payer: {
      ...YES_NO,
      label: "Ödemeyi yapan",
      help: "Borç ve ödemeler bu kişiye yazılır.",
    },
    is_primary: { ...YES_NO, label: "Önce bu kişi aranır" },
    note: { kind: "text", label: "Not", maxLength: 300 },
  },
  title: "name",
  list: {
    columns: [
      { field: "name" },
      { field: "relation_kind" },
      { field: "phone", priority: 1, sortable: false },
      { field: "can_be_informed", priority: 2, sortable: false },
      { field: "can_consent", priority: 2, sortable: false },
      { field: "is_payer", priority: 2, sortable: false },
    ],
    defaultSort: { field: "name", direction: "asc" },
    filters: [
      { id: "client", label: { term: "client" }, field: "client", kind: "ref" },
    ],
  },
  import: false,
  export: false,
  print: false,
});

/** Kurum (`party.institution`): an insurer, a firm or a public body that pays a share. */
const INSTITUTION = defineRecord({
  id: "institution",
  module: "party",
  class: "main",
  channel: "party.institution",
  terms: { one: "institution", many: "institution.plural" },
  fields: {
    ...omit(
      contactFields({ kinds: [...INSTITUTION_KINDS] }),
      "source",
      "preferred_channel"
    ),
    clients: {
      kind: "integer",
      label: { term: "client.plural" },
      readOnly: true,
    },
  } as FieldMap,
  title: "name",
  list: {
    columns: [
      { field: "name" },
      { field: "kind" },
      { field: "balance" },
      { field: "clients", sortable: false },
      { field: "phone", sortable: false },
    ],
    defaultSort: { field: "name", direction: "asc" },
    filters: contactFilters(["kind", "debtor"]),
  },
  import: {
    duplicates: ["tax_number"],
    headers: {
      name: ["kurum", "kurum adı", "unvan"],
      tax_number: ["vergi no", "vkn"],
      opening_balance: ["alacak", "bakiye", "önceki borcu"],
    },
  },
  export: {
    columns: [
      "name",
      "kind",
      "tax_number",
      "tax_office",
      "address",
      "district",
      "city",
      "balance",
    ],
  },
  print: false,
});

/** Poliçe (`party.coverage`): the institution that pays for a client, and until when. */
const COVERAGE = defineRecord({
  id: "coverage",
  module: "party",
  class: "main",
  channel: "party.coverage",
  terms: { one: "coverage", many: "coverage.plural" },
  fields: {
    client: dossier,
    institution: {
      kind: "ref",
      label: { term: "institution" },
      record: "institution",
      display: "name",
      table: "party_account",
      required: true,
    },
    policy_no: {
      kind: "text",
      label: { term: "coverage.no" },
      maxLength: 60,
      search: true,
    },
    valid_from: { kind: "date", label: "Başlangıç" },
    valid_to: { kind: "date", label: "Bitiş" },
    note: { kind: "text", label: "Not", maxLength: 300 },
  },
  title: "institution",
  list: {
    columns: [
      { field: "institution", sortable: false },
      { field: "policy_no", priority: 1, sortable: false },
      { field: "valid_to" },
    ],
    defaultSort: { field: "valid_to", direction: "desc" },
    filters: [
      { id: "client", label: { term: "client" }, field: "client", kind: "ref" },
      {
        id: "institution",
        label: { term: "institution" },
        field: "institution",
        kind: "ref",
      },
      { id: "ends", label: "Bitiş", field: "valid_to", kind: "date-range" },
    ],
  },
  import: false,
  export: false,
  print: false,
});

/** Grup (`party.group`): those who come to the same session, a couple, a family or a group. */
const GROUP = defineRecord({
  id: "client_group",
  module: "party",
  class: "main",
  channel: "party.group",
  terms: { one: "group", many: "group.plural" },
  fields: {
    name: {
      kind: "text",
      label: "Adı",
      required: true,
      maxLength: 120,
      search: true,
    },
    group_kind: {
      kind: "choice",
      label: "Tür",
      required: true,
      default: "group",
      options: GROUP_KINDS,
    },
    members: {
      kind: "ref-list",
      label: "Üyeler",
      record: "dossier",
      display: "name",
      table: "practice_client",
      required: true,
    },
    member_count: { kind: "integer", label: "Üye", readOnly: true },
  },
  title: "name",
  list: {
    columns: [
      { field: "name" },
      { field: "group_kind" },
      { field: "member_count", priority: 1, sortable: false },
    ],
    defaultSort: { field: "name", direction: "asc" },
    filters: [
      { id: "kind", label: "Tür", field: "group_kind", kind: "choice" },
      {
        id: "client",
        label: { term: "client" },
        field: "members",
        kind: "ref",
      },
    ],
  },
  import: false,
  export: false,
  print: false,
});

export {
  ANIMAL,
  ANIMAL_SEXES,
  ANIMAL_SPECIES,
  CLIENT,
  CLIENT_STATUSES,
  COVERAGE,
  DOSSIER,
  GROUP,
  GROUP_KINDS,
  INSTITUTION,
  INSTITUTION_KINDS,
  NEUTERED,
  OWNER,
  RELATION,
  RELATION_KINDS,
  SEXES,
};
