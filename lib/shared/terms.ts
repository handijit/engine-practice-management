import { createTerms } from "@handijitcom/engine-kit";

/**
 * The engine's words by key: a record names itself with them (`terms`) and a sector says one its
 * own way with all its forms (`plural`, `acc`, `gen`): a dental clinic's client is "Hasta".
 */
const ENGINE_TERMS = createTerms({
  client: "Danışan",
  "client.plural": "Danışanlar",
  "client.acc": "danışanı",
  "client.gen": "danışanın",
  dossier: "Dosya",
  "dossier.plural": "Dosyalar",
  "dossier.acc": "dosyayı",
  animal: "Hayvan",
  "animal.plural": "Hayvanlar",
  "animal.acc": "hayvanı",
  "animal.gen": "hayvanın",
  owner: "Sahip",
  "owner.plural": "Sahipler",
  "owner.acc": "sahibi",
  relation: "Yakın",
  "relation.plural": "Yakınlar",
  "relation.acc": "yakını",
  institution: "Kurum",
  "institution.plural": "Kurumlar",
  "institution.acc": "kurumu",
  coverage: "Poliçe",
  "coverage.plural": "Poliçeler",
  "coverage.acc": "poliçeyi",
  group: "Grup",
  "group.plural": "Gruplar",
  "group.acc": "grubu",
  staff: "Uzman",
  "staff.plural": "Uzmanlar",
  "staff.acc": "uzmanı",
  "staff.gen": "uzmanın",
  branch: "Branş",
  "branch.plural": "Branşlar",
  "branch.acc": "branşı",
});

export { ENGINE_TERMS };
