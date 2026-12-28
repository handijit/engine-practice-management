import type { TemplateDefinition } from "@handijitcom/doc-template";

import { OUTPUT_NAMES } from "../outputs";

const A4 = (
  code: string,
  kind: string,
  source: string
): TemplateDefinition => ({
  key: `practice.${code}`,
  name: OUTPUT_NAMES[code] as string,
  kind,
  paper: "A4",
  source: `{{> letterhead}}\n${source}\n{{> footer}}`,
});

const sign = (title: string, name = ""): string =>
  `<div><span class="hd-sign__title">${title}</span>${name}</div>`;
const box = (label: string, value: string, look = ""): string =>
  `<div class="hd-field${look}"><div class="hd-field__label">${label}</div><div class="hd-field__value">${value}</div></div>`;

/** Who signs: the person, or the relative who answers for them. */
const SIGNER = `<div class="hd-signs">
${sign("AD SOYAD", "{{signer.name}}{{#if signer.bond}} ({{signer.bond}}){{/if}}")}
${sign("TARİH", "{{#if signedOn}}{{signedOn | day}}{{/if}}")}
${sign("İMZA")}
</div>`;

/** The notice: told, never agreed to (Aydınlatma Tebliği art. 5/1-f). */
const NOTICE = A4(
  "notice",
  "letter",
  `<p class="hd-text">{{text}}</p>
<p>Bu metni okudum, bilgilendirildim.</p>
${SIGNER}`
);

/** One consent on a page of its own, apart from the notice (KVKK 2026/347). */
const CONSENT = A4(
  "consent",
  "letter",
  `<h2>{{topic}}</h2>
<p>Ben {{signer.name}}{{#if signer.bond}} ({{person}} adına, {{signer.bond}}){{/if}}, {{text}}:</p>
<ul class="hd-checks">
<li class="hd-check{{#if isGiven}} hd-check--on{{/if}}">rıza veriyorum</li>
<li class="hd-check{{#if isRefused}} hd-check--on{{/if}}">rıza vermiyorum</li>
</ul>
<p>Rıza vermemem alacağım hizmeti etkilemez. Rızamı istediğim zaman {{address}} adresine yazılı başvuruyla geri alabilirim.</p>
${SIGNER}`
);

/** What a patient is told before a procedure and signs (Hasta Hakları Yön. art. 15, 24-26). */
const PROCEDURE_CONSENT = A4(
  "procedure-consent",
  "letter",
  `{{#each copies as copy}}
{{#if copy.isSecond}}<div class="hd-page-break"></div>{{/if}}
<h2>{{service}}</h2>
{{#if isAnimal}}
<p>{{animal.name}}{{#if animal.detail}} ({{animal.detail}}){{/if}} için {{service}} işleminin amacı, riskleri, seçenekleri ve tahmini bedeli bana anlatıldı.</p>
{{else}}
<div class="hd-boxes">
${box("HASTA", "{{person}}", " hd-field--2")}
{{#if identity}}${box("KİMLİK NO", "{{identity}}")}{{/if}}
${box("TARİH VE SAAT", "{{at | datetime}}")}
{{#if informedBy}}${box("BİLGİLENDİREN", "{{informedBy}}", " hd-field--2")}{{/if}}
{{#if performedBy}}${box("İŞLEMİ YAPACAK", "{{performedBy}}", " hd-field--2")}{{/if}}
</div>
<p>Aşağıdakiler bana sözlü olarak, anlayacağım biçimde anlatıldı:</p>
{{/if}}
{{#each topics as topic}}
<h3>{{topic.label}}</h3>
<p class="hd-text">{{topic.text}}</p>
{{/each}}
{{#if isAnimal}}
<p>Tahmini bedel: {{estimate}}. Tahmini bedel aşılacaksa önce bana sorulmasını istiyorum. İşlemin yapılmasını kabul ediyorum.</p>
<div class="hd-signs">
${sign("SAHİBİ", "{{signer.name}}")}
${sign("VETERİNER HEKİM", "{{performedBy}}")}
${sign("TARİH", "{{at | day}}")}
</div>
{{else}}
<p>Sorularımı sordum, düşünmek için yeterli sürem oldu. İşlemi reddedebileceğimi ve tıbben sakınca yoksa istediğim an durdurabileceğimi biliyorum.</p>
<ul class="hd-checks">
<li class="hd-check">İşlemin yapılmasını kabul ediyorum.</li>
<li class="hd-check">Kabul etmiyorum; sonuçları bana anlatıldı.</li>
</ul>
<div class="hd-signs">
{{#if signer.bond}}
${sign("VELİ YA DA VASİ", "{{signer.name}} ({{signer.bond}})")}
{{else}}
${sign("HASTA", "{{person}}")}
{{/if}}
${sign("BİLGİLENDİREN", "{{informedBy}}")}
${sign("İŞLEMİ YAPACAK", "{{performedBy}}")}
{{#if interpreter}}${sign("TERCÜMAN", "{{interpreter}}")}{{/if}}
</div>
<p class="hd-note">{{copy.label}}</p>
{{/if}}
{{/each}}`
);

/** Tables under each other, every cell already in words: the file's whole content. */
const SECTIONS = `{{#each sections as section}}
<div class="hd-section">{{section.title}}</div>
<table class="hd-table">
<thead><tr>{{#each section.columns as column}}<th>{{column}}</th>{{/each}}</tr></thead>
<tbody>
{{#each section.rows as row}}
<tr>{{#each row.cells as cell}}<td class="hd-text">{{cell}}</td>{{/each}}</tr>
{{/each}}
</tbody>
</table>
{{/each}}`;

/** Everything kept about a person, for their own request (KVKK art. 11). */
const CLIENT_CARD = A4("client-card", "report", SECTIONS);

/** A form, filled or empty for a pen. */
const FORM = A4(
  "form",
  "report",
  `{{#if person}}<div class="hd-boxes">
${box("AD SOYAD", "{{person}}", " hd-field--2")}
${box("DOSYA NO", "{{fileNo}}")}
${box("TARİH", "{{filledAt | day}}")}
</div>{{else}}<div class="hd-boxes">
${box("AD SOYAD", "", " hd-field--2")}
${box("DOSYA NO", "")}
${box("TARİH", "")}
</div>{{/if}}
${SECTIONS}`
);

/** What a person who left handed over, and to whom. */
const HANDOVER = A4(
  "handover",
  "report",
  `<div class="hd-boxes">
${box("AYRILAN", "{{staff}}", " hd-field--2")}
${box("AYRILIŞ GÜNÜ", "{{leftOn | day}}", " hd-field--2")}
</div>
${SECTIONS}
<div class="hd-signs">
${sign("DEVREDEN", "{{staff}}")}
${sign("DEVRALAN")}
${sign("YETKİLİ")}
</div>`
);

/** What an institution owes of a period, a line for each work; without names when asked. */
const INSTITUTION_STATEMENT = A4(
  "institution-statement",
  "report",
  `<div class="hd-boxes">
${box("KURUM", "{{institution}}", " hd-field--2")}
${box("DÖNEM", "{{from | day}} – {{to | day}}", " hd-field--2")}
</div>
<table class="hd-table">
<thead><tr><th>Tarih</th><th>Dosya no</th>{{#if hasNames}}<th>Ad</th><th>{{policyLabel}}</th>{{/if}}<th>İşlem</th><th class="num">Tutar</th><th class="num">Kurum payı</th></tr></thead>
<tbody>
{{#each rows as row}}
<tr><td>{{row.on | day}}</td><td>{{row.fileNo}}</td>{{#if hasNames}}<td>{{row.name}}</td><td>{{row.policyNo}}</td>{{/if}}<td>{{row.what}}</td><td class="num">{{row.total | amount}}</td><td class="num">{{row.share | amount}}</td></tr>
{{/each}}
</tbody>
</table>
<table class="hd-totals">
<tr><td>İşlem tutarı</td><td>{{total | money}}</td></tr>
<tr><td>Kurum payı</td><td>{{share | money}}</td></tr>
</table>
{{> payment}}`
);

/** A work's own paper to a laboratory: what is wanted, never whose it is. */
const LAB_FORM: TemplateDefinition = {
  ...A4(
    "lab-form",
    "report",
    `<div class="hd-boxes">
${box("LABORATUVAR", "{{laboratory}}", " hd-field--2")}
${box("DOSYA NO", "{{fileNo}}")}
{{#if staff}}${box("İSTEYEN", "{{staff}}")}{{/if}}
${box("YAPILACAK İŞ", "{{workType}}", " hd-field--2")}
{{#if shade}}${box("RENK", "{{shade}}")}{{/if}}
{{#if area}}${box("{{areaLabel}}", "{{area}}")}{{/if}}
${box("GÖNDERİM", "{{sentOn | day}}", " hd-field--2")}
${box("BEKLENEN", "{{expectedOn | day}}", " hd-field--2")}
</div>
<div class="hd-section">NOTLAR</div>
<p class="hd-text"><br><br><br></p>
<div class="hd-signs">
${sign("GÖNDEREN")}
${sign("TESLİM ALAN")}
</div>`
  ),
  paper: "A5",
};

/** The number someone waits with; with what they came for, when asked. */
const QUEUE_SLIP: TemplateDefinition = {
  ...A4(
    "queue-slip",
    "receipt",
    `<h1 style="text-align:center">{{queueNo}}</h1>
<table class="hd-table">
<tbody>
<tr><td>Geliş</td><td class="num">{{at | datetime}}</td></tr>
<tr><td>Dosya no</td><td class="num">{{fileNo}}</td></tr>
{{#if staff}}<tr><td>{{staffLabel}}</td><td class="num">{{staff}}</td></tr>{{/if}}
{{#each lines as line}}<tr><td>{{line.name}}</td><td class="num">{{line.share | amount}}</td></tr>{{/each}}
</tbody>
</table>
{{#if hasCharges}}<table class="hd-totals">
<tr><td>Ödenecek</td><td>{{total | money}}</td></tr>
</table>{{/if}}`
  ),
  paper: "receipt-80",
};

/** Whom a paper of the work is about, and who did it. */
const VISIT_BOXES = `<div class="hd-boxes">
${box("{{clientLabel}}", "{{person}}", " hd-field--2")}
${box("TARİH", "{{on | day}}")}
{{#if staff}}${box("{{staffLabel}}", "{{staff}}")}{{/if}}
{{#if owner}}${box("SAHİP", "{{owner}}", " hd-field--2")}
{{#if weight}}${box("KİLO", "{{weight}}")}{{/if}}
{{#if animal}}${box("TÜR", "{{animal}}")}{{/if}}{{/if}}
</div>`;
const small = (
  code: string,
  source: string,
  paper: TemplateDefinition["paper"] = "A5"
): TemplateDefinition => ({ ...A4(code, "slip", source), paper });
/** A printout's second paper: a template of its own, as two under one key replace each other at every start. */
const secondOf = (template: TemplateDefinition): TemplateDefinition => ({
  ...template,
  key: `${String(template.key)}.${String(template.paper).toLowerCase()}`,
});

/** The medicines the doctor wrote, for the patient's own hand. */
const PRESCRIPTION_NOTE = small(
  "prescription-note",
  `${VISIT_BOXES}
<table class="hd-table">
<thead><tr><th>İlaç</th><th>Doz</th><th>Kullanım</th><th>Süre</th></tr></thead>
<tbody>{{#each medications as line}}
<tr><td>{{line.name}}</td><td>{{line.dose}}</td><td>{{line.usage}}</td><td>{{line.duration}}</td></tr>
{{/each}}</tbody>
</table>
<p class="hd-note">Bu not {{#if isPerson}}e-Reçete{{else}}resmî reçete{{/if}} yerine geçmez.</p>
<div class="hd-signs">
${sign("{{staffLabel}}", "{{staff}}")}
${sign("İMZA")}
</div>`
);

/** What the client takes home of the visit: the words written to be shared, and what is next. */
const INFO_SOURCE = `${VISIT_BOXES}
{{#if summary}}<p class="hd-text">{{summary}}</p>{{/if}}
{{#if medications}}<div class="hd-section">İLAÇLAR</div>
<table class="hd-table"><tbody>{{#each medications as line}}
<tr><td>{{line.name}}</td><td>{{line.dose}}</td><td>{{line.usage}}</td><td>{{line.duration}}</td></tr>
{{/each}}</tbody></table>{{/if}}
{{#if nextControlOn}}<p>{{controlDay}}nüz: <strong>{{nextControlOn | day}}</strong></p>{{/if}}
{{#if nextAt}}<p>Sıradaki randevunuz: <strong>{{nextAt}}</strong></p>{{/if}}
<p class="hd-note">Bu not {{staff}} tarafından size özel yazılmıştır. Şikâyetiniz artarsa {{#if phone}}{{phone}} numarasını{{#if isPerson}}, {{/if}}{{/if}}{{#if isPerson}}acil durumda 112'yi{{else}}{{#if phone}}{{else}}bizi{{/if}}{{/if}} arayınız.</p>`;
const INFO_NOTE = A4("info-note", "slip", INFO_SOURCE);
const INFO_NOTE_SMALL = secondOf(small("info-note", INFO_SOURCE));

/** A plan: its items by phase, or its goals under each other. */
const PLAN_PAPER = A4(
  "plan",
  "report",
  `<div class="hd-boxes">
${box("{{clientLabel}}", "{{person}}", " hd-field--2")}
{{#if phone}}${box("TELEFON", "{{phone}}")}{{/if}}
${box("DOSYA NO", "{{fileNo}}")}
${box("TARİH", "{{on | day}}")}
{{#if staff}}${box("{{staffLabel}}", "{{staff}}")}{{/if}}
</div>
{{#each phases as phase}}
{{#if phase.name}}<div class="hd-section">{{phase.name}}</div>{{/if}}
<table class="hd-table">
<thead><tr><th>İşlem</th>{{#if hasAreas}}<th>{{areaLabel}}</th>{{/if}}<th class="num">Adet</th><th>Durum</th><th class="num">Tutar</th></tr></thead>
<tbody>{{#each phase.items as item}}
<tr><td>{{item.name}}</td>{{#if hasAreas}}<td>{{item.area}}</td>{{/if}}<td class="num">{{item.quantity}}</td><td>{{item.status}}</td><td class="num">{{item.total | amount}}</td></tr>
{{/each}}</tbody>
</table>
{{/each}}
{{#if hasItems}}<table class="hd-totals">{{#if discount}}<tr><td>Ara toplam</td><td>{{subtotal | money}}</td></tr>
<tr><td>{{discountName}}</td><td>−{{discount | money}}</td></tr>{{/if}}<tr><td>{{#if discount}}Genel toplam{{else}}Toplam{{/if}} (KDV dahil)</td><td>{{total | money}}</td></tr></table>{{/if}}
{{#if goals}}<div class="hd-section">HEDEFLER</div>
<table class="hd-table">
<thead><tr><th>Düzey</th><th>Hedef</th><th>Ölçüt</th><th class="num">İlerleme</th></tr></thead>
<tbody>{{#each goals as goal}}
<tr><td>{{goal.level}}</td><td class="hd-text">{{goal.text}}</td><td class="hd-text">{{goal.criterion}}</td><td class="num">%{{goal.progress}}</td></tr>
{{/each}}</tbody>
</table>{{/if}}
<div class="hd-signs">
${sign("{{clientLabel}}", "{{person}}")}
${sign("{{staffLabel}}", "{{staff}}")}
</div>`
);

const CARD_SOURCE = `<p><strong>{{person}}</strong></p>
<h2>{{at}}</h2>
<p>{{service}}{{#if staff}} · {{staff}}{{/if}}</p>
{{#if address}}<p>{{address}}</p>{{/if}}
<p class="hd-note">Gelemeyecekseniz lütfen önceden haber verin{{#if phone}}: {{phone}}{{/if}}.</p>`;
const APPOINTMENT_CARD = small("appointment-card", CARD_SOURCE);
const APPOINTMENT_CARD_ROLL = secondOf(
  small("appointment-card", CARD_SOURCE, "receipt-80")
);

/** The lists for the wall and the telephone. */
const DAY_LIST = A4("day-list", "report", SECTIONS);
const CALL_LIST = A4("call-list", "report", SECTIONS);

/** The sessions somebody signs for: one, or those of a period. */
const SESSION_SHEET = A4(
  "session-sheet",
  "report",
  `<div class="hd-boxes">
${box("{{clientLabel}}", "{{person}}", " hd-field--2")}
${box("DOSYA NO", "{{fileNo}}")}
${box("SEANS", "{{count}}")}
</div>
<table class="hd-table">
<thead><tr><th>Tarih</th><th>Saat</th><th>Yapılan</th><th>{{staffLabel}}</th><th>İmza</th></tr></thead>
<tbody>{{#each sessions as session}}
<tr><td>{{session.on | day}}</td><td>{{session.hours}}</td><td class="hd-text">{{session.what}}</td><td>{{session.staff}}</td><td></td></tr>
{{/each}}</tbody>
</table>
{{#if summary}}<div class="hd-section">ÖZET</div><p class="hd-text">{{summary}}</p>{{/if}}
<div class="hd-signs">
${sign("{{clientLabel}} YA DA VELİSİ")}
${sign("{{staffLabel}}", "{{staff}}")}
</div>`
);

/** What the filled scales add up to, day by day: the plain sums, with nothing said of them. */
const SCALE_SUMMARY = A4(
  "scale-summary",
  "report",
  `<div class="hd-boxes">
${box("{{clientLabel}}", "{{person}}", " hd-field--2")}
${box("DOSYA NO", "{{fileNo}}")}
</div>
{{#each scales as scale}}<div class="hd-section">{{scale.name}}</div>
<table class="hd-table">
<thead><tr><th width="25%">Tarih</th><th width="50%">Puan</th><th width="25%" class="num">Sonuç</th></tr></thead>
<tbody>{{#each scale.rows as row}}
<tr><td>{{row.on | day}}</td><td>{{row.score}}</td><td class="num">{{row.value}}</td></tr>
{{/each}}</tbody>
</table>{{/each}}
<p class="hd-note">Sonuçlar formdaki yanıtların toplamıdır; tek başına tanı ya da değerlendirme yerine geçmez.</p>`
);

/** A destruction's record: codes, ways and reasons, never a name (KVKK art. 7). */
const DISPOSAL_REPORT = A4(
  "disposal-report",
  "report",
  `<div class="hd-boxes">
${box("TUTANAK NO", "{{number}}", " hd-field--2")}
${box("BAŞLANGIÇ", "{{startedAt | datetime}}")}
${box("BİTİŞ", "{{#if finishedAt}}{{finishedAt | datetime}}{{else}}Sürüyor{{/if}}")}
</div>
<p class="hd-note">Aşağıdaki kayıtlar şu nedenle imha edilmiştir: {{reason}}.</p>
${SECTIONS}
<p class="hd-note">Bu tarihten önce alınmış yedeklerde kopya durabilir; böyle bir yedek geri yüklenirse imha yinelenir.</p>
<div class="hd-signs">
${sign("İŞLEMİ YAPAN")}
${sign("TARİH")}
${sign("İMZA")}
</div>`
);

export {
  APPOINTMENT_CARD,
  APPOINTMENT_CARD_ROLL,
  CALL_LIST,
  DAY_LIST,
  INFO_NOTE,
  INFO_NOTE_SMALL,
  PLAN_PAPER,
  PRESCRIPTION_NOTE,
  SESSION_SHEET,
  CLIENT_CARD,
  CONSENT,
  DISPOSAL_REPORT,
  FORM,
  HANDOVER,
  INSTITUTION_STATEMENT,
  LAB_FORM,
  NOTICE,
  PROCEDURE_CONSENT,
  QUEUE_SLIP,
  SCALE_SUMMARY,
};
