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
    const control = service("Kontrol", 750);
    const procedure = service("Küçük girişim", 4_000, {
      duration: 60,
      consent_risks: "Örnek metin: bu bölümü hekim yazar.",
    });
    const pack = add("services.package", {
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
            animal("Fındık", deniz, { primary_staff: elif.id }),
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
            client("Zeynep Koç", "0532 555 01 06", { primary_staff: elif.id }),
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

    // The calendar: today's visits, a few of the days around it, and who waits for an hour.
    const room = add("calendar.resource", { name: "Oda 1" });
    add("calendar.resource", { name: "Oda 2" });
    const second = files[1] as Row;
    const third = files[2] as Row;
    const book = (
      client: Row,
      day: number,
      time: string,
      staff: Row,
      more: Values = {}
    ): string =>
      call<{ id: string }>("calendar.book", {
        client: client.id,
        service: visit.id,
        staff: staff.id,
        startsAt: `${daysFrom(today, day)}T${time}`,
        // The sample stands on any day, a Sunday too.
        override: "Örnek veri",
        ...more,
      }).id;
    call("calendar.confirm", {
      appointment: book(first, 0, "10:00", elif, { resources: [room.id] }),
    });
    book(second, 0, "11:00", murat);
    book(third, 0, "14:30", elif, { service: control.id });
    book(second, 1, "09:30", murat);
    book(third, 1, "15:00", elif);
    book(first, 3, "10:30", elif, { service: procedure.id });
    add("calendar.waitlist", { client: second.id, service: control.id });

    // Who is called: nobody booked an hour for this one yet.
    const quiet = files.at(-1) as Row;
    for (const [day, detail] of [
      [-2, "Yıllık kontrol zamanı geldi."],
      [0, "Sonuçları sormak için aranacak."],
      [10, "Yeni hizmetimizi anlatmak için aranacak."],
    ] as const)
      call("followups.add", {
        client: quiet.id,
        dueOn: daysFrom(today, day),
        detail,
        staff: elif.id,
      });

    // What is theirs of the work, and a day away.
    add("commission.rule", {
      name: "Uzman payı",
      method: "percent",
      rate: 4_000,
      basis: "charged",
      valid_from: daysFrom(today, -900),
    });
    call("staff.absence.add", {
      staff: murat.id,
      from: daysFrom(today, 9),
      to: daysFrom(today, 10),
      note: "Eğitim",
    });

    // Two weeks ago: seen, written, and paid in part.
    const seen = (client: Row, days: number, notes: Values): string => {
      const { ids } = call<{ ids: string[] }>("encounters.open", {
        client: client.id,
        staff: elif.id,
        kind: "Kontrol",
        // Today's began just now: eight o'clock may still be to come.
        ...(days === 0
          ? {}
          : { startedAt: `${daysFrom(today, days)}T08:00:00.000Z` }),
      });
      const encounter = ids[0] as string;
      call("encounters.save", { encounter, version: 1, ...notes });
      return encounter;
    };
    const past = seen(first, -14, {
      complaint: "Boğaz ağrısı ve ateş.",
      findings: "Boğaz kızarık, ateş 38,2.",
      summary: "Bol sıvı alın, on gün sonra kontrole gelin.",
      diagnoses: [
        {
          system: "icd10",
          code: "J06.9",
          text: "Üst solunum yolu enfeksiyonu",
          rank: "primary",
          chronicGroup: "",
        },
      ],
      medications: [
        {
          name: "Örnek ilaç 500 mg",
          dose: "1 tablet",
          usage: "Günde 2 kez, tok",
          duration: "7 gün",
          weight: null,
        },
      ],
    });
    call("encounters.close", {
      encounter: past,
      services: [{ service: control.id }],
      nextControlOn: daysFrom(today, 3),
    });
    const debt = call<{
      account: string;
      charges: { charge: string; amount: number }[];
    } | null>("billing.encounter.debt", { encounter: past });
    if (debt !== null)
      call("billing.collect", {
        account: debt.account,
        amount: kurus(100),
        method: "cash",
        charges: [{ charge: debt.charges[0]?.charge, amount: kurus(100) }],
      });
    seen(second, 0, {
      ...(isAnimals ? {} : { complaint: "Yeni başvuru." }),
    });

    // What is kept: gloves the work uses, a vaccine in lots, one of them near its day.
    const groups = call<{ rows: (Row & { name: string })[] }>(
      "catalog.group:list",
      { limit: 20 }
    ).rows;
    const product = (name: string, group: string, more: Values): Row =>
      add("catalog.product", {
        name,
        group: groups.find((row) => row.name === group)?.id,
        vat_rate: 1_000,
        ...more,
      });
    const gloves = product("Muayene eldiveni", "Sarf malzemesi", {
      purchase_price: price(3),
      critical: qty(150),
    });
    const vaccine = product("Örnek aşı", "Aşı", {
      purchase_price: price(400),
      sale_price: price(900),
      track_lots: true,
    });
    const depot = add("party.institution", {
      name: "Ege Ecza Deposu",
      kind: "supplier",
    });
    call("stock.receive", {
      supplier: (depot as Row & { account_id: string }).account_id,
      on: daysFrom(today, -20),
      documentNo: "IRS-1042",
      lines: [
        { product: gloves.id, quantity: qty(100) },
        {
          product: vaccine.id,
          quantity: qty(5),
          lot: "A1024",
          expiresOn: daysFrom(today, 20),
        },
        {
          product: vaccine.id,
          quantity: qty(10),
          lot: "B2210",
          expiresOn: daysFrom(today, 300),
        },
      ],
    });
    call("stock.consume", {
      client: first.id,
      product: vaccine.id,
      quantity: qty(1),
      staff: elif.id,
    });

    // A package sold, a plan that waits for an answer, and the till's day.
    call("plans.package.sell", { client: second.id, package: pack.id });
    const plan = add("plans.plan", {
      client: first.id,
      title: "Tedavi planı",
      plan_kind: "treatment",
    });
    for (const item of [procedure, control])
      add("plans.item", { plan: plan.id, service: item.id, quantity: 1 });
    call("plans.present", { plan: plan.id });

    // What laboratories make: one late, one just sent, one back.
    const laboratory = add("party.institution", {
      name: "Örnek Laboratuvarı",
      kind: "laboratory",
    }) as Row & { account_id: string };
    const work = (workType: string, sent: number, expected: number): string =>
      call<{ id: string }>("labwork.send", {
        client: first.id,
        laboratory: laboratory.account_id,
        workType,
        sentOn: daysFrom(today, sent),
        expectedOn: daysFrom(today, expected),
      }).id;
    work("Ölçü kalıbı", -10, -2);
    work("Prova parçası", -1, 6);
    call("labwork.return", {
      order: work("Kalıp", -20, -12),
      on: daysFrom(today, -12),
      cost: kurus(850),
    });

    // Who came to the desk today: one waits, one is inside.
    call("reception.admit", {
      client: quiet.id,
      staff: elif.id,
      services: [{ service: control.id }],
    });
    const inside = call<{ id: string }>("reception.admit", {
      client: third.id,
      staff: murat.id,
    });
    call("reception.call", { visit: inside.id });
    call("billing.deposit.take", {
      client: second.id,
      amount: kurus(1_000),
      method: "card",
    });
    const kind = add("billing.expense-kind", { name: "Kırtasiye" });
    call("treasury.expense", {
      amount: kurus(50),
      method: "cash",
      kind: kind.id,
      description: "Dosya kâğıdı",
    });
  };
