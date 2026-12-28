import type { DocumentCompany } from "@handijitcom/document-theme";
import { printAnswers } from "@handijitcom/domain-dynamic-form";
import type {
  Answer,
  Field,
  ResponseId,
  TemplateId,
} from "@handijitcom/domain-dynamic-form";
import {
  accountStatementData,
  accountStatementFile,
  accountStatementTemplate,
} from "@handijitcom/domain-party";
import type { TemplateDefinition } from "@handijitcom/doc-template";
import { PRIVACY_TEXTS } from "@handijitcom/domain-privacy";
import {
  blanksOf,
  CLIENT_CARD,
  CONSENT,
  CONSENT_RECORD,
  DISPOSAL_REPORT,
  DISPOSAL_SUBJECTS,
  fillMarks,
  FORM,
  HANDOVER,
  NOTICE,
  OUTPUT_NAMES,
  practiceError,
  PROCEDURE_CONSENT,
  PROCEDURE_TOPICS,
  RELATION,
  RELATION_KINDS,
  RISKS,
  SERVICE,
} from "@handijitcom/engine-practice-management";
import { z } from "zod";

import type { PracticeAccounts } from "./account";
import { animalDetail, needFile } from "./client";
import type { ClientFile } from "./client";
import { dossierTables, sectionsOf } from "./dossier";
import { handedFiles } from "./handover";
import { day, id } from "./input";
import { representationOf } from "./privacy";
import type { PracticeWorld } from "./world";

const words = z.string().trim().max(3000);

/** The choices of each printout, read as an operation's input is. */
const textChoices = z.object({
  /** The topic, by its id. */
  notice: id.optional(),
  /** A decision already kept: the paper of that day again. */
  record: id.optional(),
  /** The relative who answers for the person. */
  givenBy: id.nullable().optional(),
  /** The text's own blanks (`{yayın yeri}`). */
  blanks: z.record(z.string(), words).default({}),
});
const procedureChoices = z.object({
  service: id,
  informedBy: id.nullable().default(null),
  performedBy: id.nullable().default(null),
  givenBy: id.nullable().optional(),
  interpreter: words.default(""),
  estimate: words.default(""),
  /** What the doctor wrote for this person over the service's own words. */
  topics: z.record(z.string(), words).default({}),
});

const read = <T>(schema: z.ZodType<T>, given: unknown): T => {
  const result = schema.safeParse(given);
  if (result.success) return result.data;
  const [issue] = result.error.issues;
  throw practiceError(
    "INVALID",
    issue?.message as string,
    issue?.path.join(".")
  );
};

/** At most 31 letters, as Excel has it. */
const INSTALMENTS_SHEET = "Taksitler (borcun içinde)";
/** The instalments the statement's debt is paid in, under its totals and outside them. */
const INSTALMENTS = `{{#if instalments}}<div class="hd-section">03 · TAKSİTLER</div>
<p class="hd-note">Yukarıdaki borcun ödeme günleridir; bu tutarlar borca ayrıca eklenmez.</p>
<table class="hd-table">
<thead><tr><th>Taksit</th><th>Ödeme günü</th><th class="num">Tutar</th><th class="num">Ödenen</th><th class="num">Kalan</th></tr></thead>
<tbody>{{#each instalments as line}}<tr><td>{{line.label}}</td><td>{{line.dueOn | day}}</td><td class="num">{{line.amount | money}}</td><td class="num">{{line.paid | money}}</td><td class="num">{{line.open | money}}</td></tr>{{/each}}</tbody>
</table>
{{/if}}`;
const FOOTER = "{{> footer}}";
const withInstalments = (template: TemplateDefinition): TemplateDefinition => ({
  ...template,
  source: template.source.replace(FOOTER, `${INSTALMENTS}${FOOTER}`),
});

/** The engine's printed outputs (engine document section 6.4). */
const registerOutputs = (
  world: PracticeWorld,
  account: PracticeAccounts
): void => {
  const { clock, outputs, privacy, program, record, services } = world;
  const { forms } = services;

  const needed = <T>(row: T | null | undefined, message: string): T => {
    if (row === null || row === undefined)
      throw practiceError("NOT_FOUND", message);
    return row;
  };
  const document = (code: string, subtitle = "") => ({
    title: OUTPUT_NAMES[code] as string,
    subtitle,
  });

  /** Who signs for a file: the person, an animal's owner, or the relative who may. */
  const signerOf = (
    file: ClientFile,
    givenBy: string | null | undefined
  ): { readonly name: string; readonly bond: string } => {
    const relation =
      typeof givenBy === "string" ? record(RELATION.id).get(givenBy) : null;
    if (relation !== null)
      return {
        name: relation["name"] as string,
        bond: (
          RELATION_KINDS.find(
            ({ value }) => value === relation["relation_kind"]
          ) as { label: string }
        ).label,
      };
    if (
      file.kind === "person" &&
      representationOf(services, file.contact_id, clock.today()).required
    )
      throw practiceError(
        "INVALID",
        "Çocuk ya da kısıtlı adına veli ya da vasi imzalar; rıza verebilen yakınını seçin.",
        "givenBy"
      );
    return { name: personOf(file), bond: "" };
  };
  /** The person a paper is about: an animal's is its owner's. */
  const personOf = (file: ClientFile): string =>
    file.kind === "person"
      ? file.display_name
      : (
          services.party.contacts.get(file.contact_id as never) as {
            name: string;
          }
        ).name;

  /** A text with its marks filled; the paper is not printed with an empty one (YASAL). */
  const filled = (
    text: string,
    company: DocumentCompany,
    blanks: Readonly<Record<string, string>>
  ): string => {
    const { address, legalName, name, phone } = company;
    const own: Readonly<Record<string, string>> = {
      kurum: legalName || name,
      adres: address ?? "",
      telefon: phone ?? "",
    };
    const missing = [
      ...Object.keys(own).filter(
        (mark) => text.includes(`{${mark}}`) && own[mark] === ""
      ),
      ...blanksOf(text).filter((mark) => (blanks[mark] ?? "") === ""),
    ];
    if (missing.length > 0)
      throw practiceError(
        "INVALID",
        `Metindeki şu yerler boş: ${missing.join(", ")}. Kurum bilgisini Ayarlar › Kurum bilgisi'nden, ötekileri buradan doldurun.`,
        "blanks"
      );
    return fillMarks(text, { ...blanks, ...own });
  };

  for (const code of ["notice", "consent"] as const)
    outputs.register({
      code,
      layouts: { A4: code === "notice" ? NOTICE : CONSENT },
      // As printed: a kept paper goes on with the name it was signed under.
      title: (_clientId, _params, { topic, person }) =>
        [OUTPUT_NAMES[code], topic, person].join(" · "),
      data: (clientId, company, params) => {
        const asked = read(textChoices, params);
        const file = needFile(world, clientId);
        const kept =
          asked.record === undefined
            ? null
            : needed(
                privacy.consents
                  .history(file.contact_id)
                  .find((each) => each.id === asked.record),
                "Rıza kaydı bulunamadı."
              );
        const topic = needed(
          privacy.notices.get(kept?.noticeId ?? asked.notice ?? ""),
          "Metin bulunamadı."
        );
        if (topic.kind !== code)
          throw practiceError("INVALID", "Metin bu belgenin değil.", "notice");
        const revision = needed(
          kept === null
            ? topic.current
            : privacy.notices.revision(kept.revisionId),
          "Metin yayınlanmamış."
        );
        const row =
          kept === null ? null : record(CONSENT_RECORD.id).get(kept.id);
        return {
          company,
          document: document(code, `Sürüm ${String(revision.revision)}`),
          topic: topic.title,
          text: filled(revision.text, company, asked.blanks),
          address: company.address ?? "",
          person: personOf(file),
          signer:
            row === null
              ? signerOf(file, asked.givenBy)
              : {
                  name:
                    (row["given_by_name"] as string | null) ?? personOf(file),
                  bond: "",
                },
          signedOn: row === null ? null : row["given_on"],
          isGiven: kept?.decision === "given",
          isRefused: kept?.decision === "refused",
        };
      },
      // The paper of a decision is what was signed: it is kept as it was first printed.
      frozen: (_clientId, params) => read(textChoices, params).record ?? false,
    });

  outputs.register({
    code: "procedure-consent",
    layouts: { A4: PROCEDURE_CONSENT },
    title: (clientId) =>
      `${OUTPUT_NAMES["procedure-consent"] as string} · ${needFile(world, clientId).display_name}`,
    data: (clientId, company, params) => {
      const asked = read(procedureChoices, params);
      const file = needFile(world, clientId);
      const service = needed(
        record(SERVICE.id).get(asked.service),
        `${program.term("service")} bulunamadı.`
      );
      const textOf = (field: string): string =>
        asked.topics[field] ?? (service[field] as string | null) ?? "";
      // Without the risks the doctor wrote there is nothing to agree to (HHY art. 15).
      if (textOf(RISKS) === "")
        throw practiceError(
          "INVALID",
          "Olası istenmeyen sonuçlar boş; hekim doldurmadan form basılmaz.",
          `topics.${RISKS}`
        );
      const staffName = (staffId: string | null): string =>
        staffId === null
          ? ""
          : needed(
              services.employee.staff.get(staffId as never),
              `${program.term("staff")} bulunamadı.`
            ).name;
      const isAnimal = file.kind === "animal";
      if (isAnimal && asked.estimate === "")
        throw practiceError("INVALID", "Tahmini bedeli yazın.", "estimate");
      const contact = services.party.contacts.get(file.contact_id as never);
      return {
        company,
        document: document("procedure-consent"),
        service: service["name"],
        isAnimal,
        animal: {
          name: file.display_name,
          detail: animalDetail(file),
        },
        person: personOf(file),
        identity: (contact as { taxNumber: string }).taxNumber,
        signer: signerOf(file, asked.givenBy),
        at: new Date(clock.now()).toISOString(),
        informedBy: staffName(asked.informedBy),
        performedBy: staffName(asked.performedBy),
        interpreter: asked.interpreter,
        estimate: asked.estimate,
        topics: PROCEDURE_TOPICS.map(({ field, print }) => ({
          label: print,
          text: textOf(field),
        })).filter(({ text }) => text !== ""),
        // One stays with the patient (HHY art. 26).
        copies: isAnimal
          ? [{ isSecond: false, label: "" }]
          : [
              { isSecond: false, label: "1. nüsha: kurumda kalır." },
              { isSecond: true, label: "2. nüsha: hastaya verilir." },
            ],
      };
    },
  });

  outputs.register({
    code: "client-card",
    layouts: { A4: CLIENT_CARD },
    title: (clientId) =>
      `${OUTPUT_NAMES["client-card"] as string} · ${needFile(world, clientId).display_name}`,
    data: (clientId, company) => ({
      company,
      document: document("client-card", needFile(world, clientId).file_no),
      person: needFile(world, clientId).display_name,
      sections: sectionsOf(dossierTables(world, account, clientId)),
    }),
    excel: (clientId) => ({
      tables: dossierTables(world, account, clientId),
    }),
  });

  /** Whose work a row is, where the account pays for several. */
  const aboutLabel = program.term("client");
  /** An account's statement (ORTAK section 17): a person's, an owner's or an institution's. */
  const statementOf = (accountId: string, params: unknown) => {
    const range = read(
      z.object({ from: day.optional(), to: day.optional() }),
      params
    );
    const holder = needed(
      services.party.accounts.get(accountId as never),
      "Kayıt bulunamadı."
    );
    const contact = services.party.contacts.get(holder.contactId) as {
      name: string;
      phoneE164: string;
    };
    return {
      statement: account.statement(accountId, {
        ...(range.from === undefined ? {} : { from: range.from }),
        ...(range.to === undefined ? {} : { to: range.to }),
      }),
      customer: {
        name: contact.name,
        phone: contact.phoneE164 || null,
      },
      today: clock.today(),
    };
  };
  outputs.register({
    code: "account-statement",
    layouts: {
      A4: withInstalments(
        accountStatementTemplate({ partyLabel: "Ad", aboutLabel })
      ),
    },
    data: (accountId, company, params) => {
      const asked = statementOf(accountId, params);
      const { instalments } = asked.statement;
      return {
        company,
        ...accountStatementData(asked),
        ...(instalments.length === 0
          ? {}
          : { instalments: instalments.map((line) => ({ ...line })) }),
      };
    },
    excel: (accountId, params) => {
      const asked = statementOf(accountId, params);
      const { instalments } = asked.statement;
      const { tables } = accountStatementFile({ ...asked, aboutLabel });
      return instalments.length === 0
        ? { tables }
        : {
            tables: [
              ...tables,
              {
                // The sheet's name says it: these are not to be added to the statement.
                name: INSTALMENTS_SHEET,
                columns: [
                  { header: "Taksit", width: 20 },
                  { header: "Ödeme günü", kind: "date" as const },
                  { header: "Tutar", kind: "money" as const },
                  { header: "Ödenen", kind: "money" as const },
                  { header: "Kalan", kind: "money" as const },
                ],
                rows: instalments.map(
                  ({ amount, dueOn, label, open, paid }) => [
                    label,
                    dueOn,
                    amount / 100,
                    paid / 100,
                    open / 100,
                  ]
                ),
              },
            ],
          };
    },
  });

  /** A form's questions by their sections; a table under its own question. */
  const formSections = (
    fields: readonly Field[],
    answers: Readonly<Record<string, Answer>> | null
  ) => {
    const sections = new Map<
      string,
      { title: string; columns: string[]; rows: { cells: string[] }[] }
    >();
    const tables: {
      title: string;
      columns: string[];
      rows: { cells: string[] }[];
    }[] = [];
    for (const line of printAnswers(fields, answers ?? {})) {
      const title = (line.section || "Sorular").toLocaleUpperCase("tr");
      if (line.table !== null && answers !== null) {
        tables.push({
          title: line.label.toLocaleUpperCase("tr"),
          columns: line.table.columns.map(({ label }) => label),
          rows: line.table.rows.map((cells) => ({ cells: [...cells] })),
        });
        continue;
      }
      const section = sections.get(title) ?? {
        title,
        columns: ["Soru", "Yanıt"],
        rows: [],
      };
      section.rows.push({
        cells: [line.label, answers === null ? "" : line.value],
      });
      sections.set(title, section);
    }
    return [...sections.values(), ...tables];
  };
  /** A filled form, or a template printed empty. */
  const formOf = (recordId: string) => {
    const response = forms.responses.get(recordId as ResponseId);
    if (response !== null)
      return {
        name: response.templateName,
        revision: response.revision,
        response,
      };
    const template = needed(
      forms.templates.get(recordId as TemplateId),
      "Form bulunamadı."
    );
    return {
      name: template.name,
      revision: needed(
        forms.templates.revisionInForce(template.id),
        "Form yayınlanmamış; önce yayınlayın."
      ),
      response: null,
    };
  };
  outputs.register({
    code: "form",
    layouts: { A4: FORM },
    title: (recordId) => formOf(recordId).name,
    data: (recordId, company) => {
      const { name, revision, response } = formOf(recordId);
      const file =
        response?.target == null ? null : needFile(world, response.target.id);
      return {
        company,
        document: {
          title: name,
          subtitle: `Sürüm ${String(revision.revisionNo)}`,
        },
        person: file?.display_name ?? "",
        fileNo: file?.file_no ?? "",
        filledAt: response?.filledAt ?? null,
        sections: formSections(revision.fields, response?.answers ?? null),
      };
    },
  });

  outputs.register({
    code: "handover",
    layouts: { A4: HANDOVER },
    data: (staffId, company, params) => {
      const { leftOn } = read(z.object({ leftOn: day }), params);
      return {
        company,
        document: document("handover"),
        staff: needed(
          services.employee.staff.get(staffId as never),
          `${program.term("staff")} bulunamadı.`
        ).name,
        leftOn,
        sections: [
          {
            title: program.term("dossier.plural").toLocaleUpperCase("tr"),
            columns: [
              `${program.term("dossier")} no`,
              program.term("client"),
              "Devralan",
            ],
            rows: handedFiles(world, staffId, leftOn).map(
              ({ file_no, name, target }) => ({
                cells: [file_no, name, target],
              })
            ),
          },
        ],
      };
    },
  });

  outputs.register({
    code: "disposal-report",
    layouts: { A4: DISPOSAL_REPORT },
    data: (runId, company) => {
      const run = needed(privacy.disposal.get(runId), "Tutanak bulunamadı.");
      const { methods, outcomes, reasons } = PRIVACY_TEXTS;
      return {
        company,
        document: document("disposal-report"),
        number: run.id.slice(-12).toUpperCase(),
        startedAt: run.startedAt,
        finishedAt: run.finishedAt,
        reason: reasons[run.reason],
        sections: [
          {
            title: "KAYITLAR",
            columns: ["Kayıt kodu", "Kayıt", "Yöntem", "Sonuç"],
            rows: run.items.map(({ id: itemId, subject, method, outcome }) => ({
              cells: [
                // The code a record made anonymous goes on with; never a name.
                itemId.slice(-12),
                program.text(
                  (
                    DISPOSAL_SUBJECTS.find(
                      ({ value }) => value === subject
                    ) as (typeof DISPOSAL_SUBJECTS)[number]
                  ).label
                ),
                methods[method],
                outcome === null ? "Bekliyor" : outcomes[outcome],
              ],
            })),
          },
        ],
      };
    },
    // Nothing of a finished run changes any more.
    frozen: (runId) => privacy.disposal.get(runId)?.finishedAt != null,
  });
};

export { read, registerOutputs };
