import { openPractice, tl } from "./practice";
import type { Practice } from "./practice";

/** A visit of 1.000 TL: the insurer pays 600 of it, the person 400. */
const insuredVisit = (options: Parameters<typeof openPractice>[0] = {}) => {
  const practice: Practice = openPractice(options);
  const { add, call } = practice;
  const doctor = practice.employee("Dr. Elif Kaya");
  const exam = add("services.service", {
    name: "Muayene",
    sale_price: 10_000_000,
    duration: 30,
  });
  const ayse = practice.client("Ayşe Demir");
  const insurer = practice.institution("Örnek Sigorta");
  const payer = insurer["account_id"] as string;
  add("party.coverage", { client: ayse.id, institution: insurer.id });
  add("services.coverage-rule", {
    institution: payer,
    share_kind: "percent",
    rate: 6_000,
  });
  const [encounter = ""] = call<{ ids: string[] }>("encounters.open", {
    client: ayse.id,
    staff: doctor.id,
    kind: "Muayene",
  }).ids;
  call("encounters.close", { encounter, services: [{ service: exam.id }] });
  return {
    ...practice,
    account: practice.file(ayse.id).accountId,
    ayse,
    encounter,
    payer,
    collect: (account: string, lira: number) =>
      call<{ id: string }>("billing.collect", {
        account,
        amount: tl(lira),
        method: "cash",
      }),
  };
};

export { insuredVisit };
