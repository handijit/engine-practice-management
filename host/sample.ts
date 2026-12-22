import type { SampleScript } from "@handijitcom/engine-kit/sqlite";

type Row = { readonly id: string; readonly version: number };
type Values = Readonly<Record<string, unknown>>;

/** `day` moved by whole days. */
const daysFrom = (day: string, count: number): string =>
  new Date(Date.parse(`${day}T00:00:00Z`) + count * 86_400_000)
    .toISOString()
    .slice(0, 10);
const kurus = (lira: number): number => lira * 100;
const price = (lira: number): number => lira * 10_000;
/** A measured value as it is kept (`Qty4`). */
const qty = (value: number): number => Math.round(value * 10_000);

/** The host's sample: a small practice, so that no screen opens empty. */
export const sampleOf =
  (clients: "animals" | "people"): SampleScript =>
  (call, { today }) => {
    const add = (channel: string, values: Values): Row =>
      call<{ row: Row }>(`${channel}:save`, values).row;
    const isAnimals = clients === "animals";

    const branch = add("staff.skill", { name: "Genel" });
    const employee = (name: string, title: string): Row =>
      add("staff.employee", {
        name,
        title,
        skills: [branch.id],
        hours: ["1", "2", "3", "4", "5"].map((day) => ({
          day,
          start: "09:00",
          end: "18:00",
        })),
        hired_on: daysFrom(today, -900),
      });
    const elif = employee("Elif Demir", "Uzman");
    const murat = employee("Murat Kaya", "Uzman");

    const service = (name: string, lira: number, more: Values = {}): Row =>
      add("services.service", {
        name,
        sale_price: price(lira),
        vat_rate: 1_000,
        duration: 30,
        discipline: branch.id,
        ...more,
      });
    const visit = service("Muayene", 1_500, {
      checklist: [{ title: "Kimlik fotokopisi" }],
    });
    service("Kontrol", 750);
    service("Küçük girişim", 4_000, {
      duration: 60,
      consent_risks: "Örnek metin: bu bölümü hekim yazar.",
    });
    add("services.package", {
      name: "10 seanslık paket",
      service: visit.id,
      sessions: 10,
      valid_days: 180,
      sale_price: price(12_000),
      vat_rate: 1_000,
    });

    const insurer = add("party.institution", {
      name: "Güven Sigorta",
      kind: "insurance",
      phone: "0216 555 01 01",
    });
    add("services.coverage-rule", {
      institution: insurer.id,
      share_kind: "percent",
      rate: 8_000,
    });
    add("services.price-list", {
      name: "Güven Sigorta fiyatları",
      institution: insurer.id,
      lines: [{ service: visit.id, price: price(1_200) }],
    });

    const measure = (name: string, code: string, more: Values = {}): Row =>
      add("forms.measure-type", { name, code, ...more });
    const weight = measure("Kilo", "kilo", { unit: "kg" });
    const height = measure("Boy", "boy", { unit: "cm" });
    measure("Beden kitle indeksi", "bki", {
      ref_low: qty(18.5),
      ref_high: qty(24.9),
      formula: "kilo / ((boy / 100) * (boy / 100))",
    });
    add("forms.code", { code: "J06.9", text: "Üst solunum yolu enfeksiyonu" });

    const template = call<{ id: string; version: number }>(
      "forms.template.fields.save",
      {
        code: "basvuru",
        name: "Başvuru formu",
        kind: "history",
        fields: [
          {
            kind: "text",
            code: "yakinma",
            label: "Başvuru nedeni",
            multiline: true,
            required: true,
          },
          {
            kind: "yes_no",
            code: "ilac",
            label: "Sürekli kullandığı ilaç var mı?",
            section: "Öykü",
            normal: false,
          },
          {
            kind: "choice",
            code: "uyku",
            label: "Uyku",
            section: "Öykü",
            options: [
              { code: "iyi", label: "İyi", normal: true },
              { code: "kotu", label: "Kötü" },
            ],
          },
          {
            kind: "scale",
            code: "agri",
            label: "Ağrı",
            section: "Öykü",
            min: 0,
            max: 10,
            minLabel: "Yok",
            maxLabel: "Dayanılmaz",
          },
        ],
      }
    );
    call("forms.template.publish", template);

    const notice = add("consent.notice", {
      title: "Aydınlatma metni",
      notice_kind: "notice",
      code: "kvkk",
      text: "{kurum} olarak kimlik, iletişim ve sağlık bilgilerinizi hizmeti yürütmek için işleriz. Adresimiz: {adres}, {telefon}.",
    });
    add("consent.notice", {
      title: "Mesajla hatırlatma rızası",
      notice_kind: "consent",
      text: "{kurum} randevumu telefonuma mesajla hatırlatabilir.",
    });

    const files = isAnimals
      ? (() => {
          const owner = (name: string, phone: string, more: Values = {}): Row =>
            add("party.owner", { name, phone, city: "Kocaeli", ...more });
          const ayse = owner("Ayşe Yılmaz", "0532 555 01 01", {
            opening_balance: kurus(1_500),
          });
          const deniz = owner("Deniz Arslan", "0532 555 01 02");
          const animal = (name: string, of: Row, more: Values = {}): Row =>
            add("party.animal", { name, owner: of.id, ...more });
          return [
            animal("Pamuk", ayse, {
              sex: "female",
              birth_date: "2021-04-10",
              alert_note: "Penisilin alerjisi",
              primary_staff: elif.id,
            }),
            animal("Karabaş", deniz, { primary_staff: murat.id }),
            animal("Boncuk", ayse, { client_status: "prospect" }),
          ];
        })()
      : (() => {
          const client = (
            name: string,
            phone: string,
            more: Values = {}
          ): Row =>
            add("party.client", { name, phone, city: "Kocaeli", ...more });
          const all = [
            client("Ayşe Yılmaz", "0532 555 01 01", {
              sex: "female",
              birth_date: "1984-04-10",
              alert_note: "Penisilin alerjisi",
              primary_staff: elif.id,
              opening_balance: kurus(1_500),
            }),
            client("Deniz Arslan", "0532 555 01 02", {
              birth_date: daysFrom(today, -9 * 365),
              primary_staff: murat.id,
            }),
            client("Fatma Şahin", "0532 555 01 03", {
              client_status: "prospect",
            }),
            client("Kemal Aydın", "0532 555 01 04", {
              client_status: "passive",
            }),
          ];
          add("party.relation", {
            client: (all[1] as Row).id,
            name: "Selin Arslan",
            phone: "0532 555 01 05",
            relation_kind: "parent",
            can_consent: true,
            can_be_informed: true,
            is_payer: true,
          });
          add("party.group", {
            name: "Yılmaz ailesi",
            group_kind: "family",
            members: [(all[0] as Row).id, (all[1] as Row).id],
          });
          return all;
        })();
    const first = files[0] as Row;
    add("party.coverage", {
      client: first.id,
      institution: insurer.id,
      policy_no: "GS-1001",
      valid_to: daysFrom(today, 200),
    });
    add("consent.record", {
      client: first.id,
      notice: notice.id,
      given_channel: "signature",
    });
    for (const [day, value] of [
      [-60, 71],
      [-1, 68.4],
    ] as const)
      call("forms.measure.save", {
        client: first.id,
        on: daysFrom(today, day),
        items: [
          { type: weight.id, value: qty(value) },
          { type: height.id, value: qty(168) },
        ],
      });
    const entity = { type: "practice.client", id: first.id };
    const response = call<string>("forms.response.start", {
      template: template.id,
      owner: entity,
      target: entity,
    });
    const { version } = call<{ version: number }>("forms.response.answer", {
      id: response,
      version: 1,
      values: { yakinma: "Boğaz ağrısı", ilac: false, uyku: "iyi", agri: 3 },
    });
    call("forms.response.complete", { id: response, version });
    call("forms.response.start", {
      template: template.id,
      owner: entity,
      target: entity,
    });
  };
