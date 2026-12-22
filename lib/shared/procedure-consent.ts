/**
 * What a person is told before a procedure (Hasta Hakları Yön. art. 15), as the service's card
 * keeps it and the doctor completes it. The program gives no medical text of its own.
 */
const PROCEDURE_TOPICS = Object.freeze([
  {
    field: "consent_condition",
    label: "Hastalığın olası nedenleri ve seyri",
    print: "Hastalığımın olası nedenleri ve nasıl seyredeceği",
  },
  {
    field: "consent_procedure",
    label: "İşlem: ne, nerede, nasıl, süresi",
    print:
      "İşlemin ne olduğu, kim tarafından, nerede, nasıl yapılacağı ve tahmini süresi",
  },
  {
    field: "consent_options",
    label: "Öteki seçenekler, yararları ve riskleri",
    print: "Öteki tanı ve tedavi seçenekleri, yararları ve riskleri",
  },
  {
    field: "consent_risks",
    label: "Olası istenmeyen sonuçlar",
    print: "İşlemin olası istenmeyen sonuçları",
  },
  {
    field: "consent_refusal",
    label: "Kabul edilmezse doğabilecekler",
    print: "Kabul etmezsem doğabilecek yarar ve riskler",
  },
  {
    field: "consent_drugs",
    label: "Kullanılacak ilaçların önemli özellikleri",
    print: "Kullanılacak ilaçların önemli özellikleri",
  },
  {
    field: "consent_advice",
    label: "Dikkat edilmesi gerekenler",
    print: "Sağlığım için dikkat etmem gerekenler",
  },
  {
    field: "consent_help",
    label: "Gerekirse nereden yardım alınacağı",
    print: "Gerekirse aynı konuda nereden tıbbi yardım alacağım",
  },
] as const);

type ProcedureTopic = (typeof PROCEDURE_TOPICS)[number]["field"];

/** Without the risks, written by the doctor, the form is not printed. */
const RISKS: ProcedureTopic = "consent_risks";

export type { ProcedureTopic };
export { PROCEDURE_TOPICS, RISKS };
