// What a form writes is what was read for what is chosen now: while it is on its way nothing is
// saved, a read that failed is said, and nothing of the last choice is written under this one.
import { todayIso } from "@handijitcom/app-kit";
import { fireEvent, screen, within } from "@testing-library/react";
import type { ReactElement } from "react";
import { expect, test } from "vitest";

import { hostProgram } from "../../host/program";
import { AccountTab } from "../../lib/react/account";
import { AdmitDialog } from "../../lib/react/dialogs/admit";
import { BookingDialog } from "../../lib/react/dialogs/booking";
import { ChargeAddDialog } from "../../lib/react/dialogs/charge";
import { DisposalDialog } from "../../lib/react/dialogs/disposal";
import { InstalmentPlanDialog } from "../../lib/react/dialogs/instalments";
import { InvoiceDraftDialog } from "../../lib/react/dialogs/invoice";
import { LabWorkDialog } from "../../lib/react/dialogs/labwork";
import { PackageSaleDialog } from "../../lib/react/dialogs/package-sale";
import { SaleDialog } from "../../lib/react/dialogs/sale";
import { DiscardDialog, UsageDialog } from "../../lib/react/dialogs/stock";
import { DocumentsTab } from "../../lib/react/pages/client-documents";
import { EncounterPage } from "../../lib/react/pages/EncounterPage";
import { NewClientPage } from "../../lib/react/pages/NewClientPage";
import { ReceiveGoodsPage } from "../../lib/react/pages/GoodsPage";
import { StatementPage } from "../../lib/react/pages/StatementPage";
import { openPractice } from "../support/practice";
import type { Row } from "../support/practice";
import {
  goTo,
  openProgram,
  settle,
  shownText,
  slowly,
} from "../support/screen";

const program = hostProgram("people");
const none = (): void => undefined;

const clinic = () => {
  const noon = Date.parse(`${todayIso()}T09:00:00Z`);
  const practice = openPractice({ program, now: () => noon });
  const { add, call } = practice;
  const doctor = practice.employee("Dr. Elif Kaya");
  const service = (name: string, more = {}): Row =>
    add("services.service", {
      name,
      sale_price: 10_000_000,
      duration: 30,
      ...more,
    });
  const slow = slowly(practice);
  const [group] = practice.list("catalog.group").rows;
  return {
    ...practice,
    slow,
    product: (name: string, more = {}): Row =>
      add("catalog.product", {
        name,
        group: group?.id,
        vat_rate: 2000,
        ...more,
      }),
    doctor,
    service,
    book: (client: Row, of: Row, more = {}) =>
      call<{ id: string }>("calendar.book", {
        client: client.id,
        service: of.id,
        staff: doctor.id,
        startsAt: `${todayIso()}T14:00`,
        override: "Deneme",
        ...more,
      }).id,
    /** The screen alone, inside the program. */
    show: async (screenOf: () => ReactElement): Promise<void> => {
      await openProgram(slow, program, "active", {
        pages: [
          {
            id: "trial",
            label: "Deneme ekranı",
            icon: null,
            after: "today",
            about: "Deneme.",
            render: screenOf,
          },
        ],
      });
      await goTo("Deneme ekranı");
      await settle();
    },
  };
};

const button = (name: string | RegExp): HTMLElement =>
  screen.getAllByRole("button", { name })[0] as HTMLElement;
const isClosed = (name: string | RegExp): boolean => {
  const found = button(name);
  return (
    found.hasAttribute("disabled") ||
    found.getAttribute("aria-disabled") === "true"
  );
};
const press = async (name: string | RegExp): Promise<void> => {
  fireEvent.click(button(name));
  await settle();
};
/** The next Wednesday: the practice is open. */
const workday = (): string => {
  const day = new Date(`${todayIso()}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + ((10 - day.getUTCDay()) % 7 || 7));
  return day.toISOString().slice(0, 10);
};
/** Picks a record in the box of a label. */
const choose = async (label: RegExp, option: RegExp): Promise<void> => {
  const [box] = screen.getAllByRole("combobox", { name: label });
  fireEvent.click(box as HTMLElement);
  await settle();
  fireEvent.click(await screen.findByRole("option", { name: option }));
  await settle();
};
const text = (): string => shownText();

const encounterOf = (
  { call }: ReturnType<typeof clinic>,
  appointment: string
): string =>
  call<{ ids: string[] }>("encounters.open", {
    kind: program.lists.encounterKinds[0],
    appointment,
  }).ids[0] as string;

const plannedVisit = () => {
  const at = clinic();
  const client = at.client("Ayşe Demir");
  const filling = at.service("Dolgu");
  const plan = at.add("plans.plan", {
    client: client.id,
    title: "Tedavi planı",
    plan_kind: "treatment",
  });
  const item = at.add("plans.item", {
    plan: plan.id,
    service: filling.id,
    quantity: 1,
  });
  at.call("plans.present", { plan: plan.id });
  at.call("plans.decide", {
    plan: plan.id,
    items: [{ item: item.id, decision: "accepted" }],
  });
  const visit = at.book(client, filling, { planItem: item.id });
  return { ...at, item, encounter: encounterOf(at, visit) };
};

test("ends an encounter only with the plan's item it was given for", async () => {
  const at = plannedVisit();
  await at.show(() => <EncounterPage id={at.encounter} />);
  at.slow.hold("plans.item:list");
  await press("Bitir");
  const submit = within(await screen.findByRole("dialog")).getByRole("button", {
    name: "Bitir",
  });
  fireEvent.click(submit);
  await settle();
  const status = () =>
    at.call<{ status: string }>("encounters.get", { encounter: at.encounter })
      .status;
  expect(status()).toBe("open");
  await at.slow.free("plans.item:list");
  fireEvent.click(submit);
  await settle();
  expect(status()).toBe("closed");
  expect(at.get("plans.item", at.item.id)["item_status"]).toBe("done");
  expect(at.list("billing.charge").total).toBe(1);
});

test("says a plan that cannot be read, and reads it again", async () => {
  const at = plannedVisit();
  await at.show(() => <EncounterPage id={at.encounter} />);
  at.slow.refuse("plans.item:list");
  await press("Bitir");
  const dialog = await screen.findByRole("dialog");
  expect(dialog.textContent).toContain("Okunamadı.");
  at.slow.allow("plans.item:list");
  await press("Yeniden dene");
  expect(dialog.textContent).not.toContain("Okunamadı.");
  expect(dialog.textContent).toContain("Dolgu");
});

test("uses the supplies of a service added after an amount was changed", async () => {
  const at = clinic();
  const [glove, gauze] = [at.product("Eldiven"), at.product("Gazlı bez")];
  const uses = (of: Row) => ({
    supplies: [{ product: of.id, quantity: 10_000 }],
  });
  const first = at.service("Muayene", uses(glove));
  at.service("Pansuman", uses(gauze));
  const client = at.client("Ayşe Demir");
  const encounter = encounterOf(at, at.book(client, first));
  await at.show(() => <EncounterPage id={encounter} />);
  await press("Bitir");
  fireEvent.change(screen.getByLabelText("Eldiven, miktar"), {
    target: { value: "3" },
  });
  await choose(/^Yapılan .* ekle/u, /Pansuman/u);
  expect(screen.getByLabelText("Gazlı bez, miktar")).toBeTruthy();
  const submit = within(screen.getByRole("dialog")).getByRole("button", {
    name: "Bitir",
  });
  fireEvent.click(submit);
  await settle();
  const used = at
    .list("stock.usage")
    .rows.map((row) => [row["product_name"], row["quantity"]]);
  expect(used.sort()).toEqual([
    ["Eldiven", 30_000],
    ["Gazlı bez", 10_000],
  ]);
});

test("closes with the control day just written, and keeps the note", async () => {
  const at = clinic();
  const client = at.client("Ayşe Demir");
  const encounter = encounterOf(at, at.book(client, at.service("Muayene")));
  const kept = () =>
    at.call<{ complaint: string; findings: string; nextControlOn: string }>(
      "encounters.get",
      { encounter }
    );
  await at.show(() => <EncounterPage id={encounter} />);
  const box = (label: RegExp): HTMLInputElement =>
    screen.getAllByLabelText<HTMLInputElement>(label)[0] as HTMLInputElement;
  const complaint = new RegExp(`^${program.term("complaint")}`, "u");
  const findings = new RegExp(`^${program.term("findings")}`, "u");
  fireEvent.change(box(complaint), { target: { value: "Ağrı" } });
  at.slow.hold("encounters.get");
  await press("Kaydet");
  // The note does not go back while it is read again, and what is typed now goes on over it.
  expect(box(complaint).value).toBe("Ağrı");
  fireEvent.change(box(findings), { target: { value: "Şişlik" } });
  await press("Kaydet");
  await at.slow.free("encounters.get");
  expect(kept()).toMatchObject({ complaint: "Ağrı", findings: "Şişlik" });

  const day = `${String(Number(todayIso().slice(0, 4)) + 1)}-03-10`;
  fireEvent.change(box(new RegExp(`^${program.term("control.next")}`, "u")), {
    target: { value: day },
  });
  at.slow.hold("encounters.get");
  await press("Bitir");
  expect(screen.queryByTestId("encounter-close-dialog")).toBeNull();
  await at.slow.free("encounters.get");
  const submit = within(
    await screen.findByTestId("encounter-close-dialog")
  ).getByRole("button", { name: "Bitir" });
  fireEvent.click(submit);
  await settle();
  expect(kept().nextControlOn).toBe(day);
});

test("admits who is chosen, never the one chosen before", async () => {
  const at = clinic();
  const [ela, can] = [at.client("Ela Demir"), at.client("Can Kaya")];
  at.book(ela, at.service("Muayene"));
  await at.show(() => <AdmitDialog onClose={none} onDone={none} />);
  const label = new RegExp(`^${program.term("client")}`, "u");
  await choose(label, /Ela Demir/u);
  expect(text()).toContain("randevusu var");
  at.slow.hold("calendar.appointment:list");
  await choose(label, /Can Kaya/u);
  expect(text()).not.toContain("randevusu var");
  expect(isClosed("Kabul et")).toBe(true);
  await at.slow.free("calendar.appointment:list");
  await press("Kabul et");
  expect(at.list("reception.visit").rows.map((row) => row["client"])).toEqual([
    can.id,
  ]);
});

test("books the usual service of the present person", async () => {
  const at = clinic();
  const [ela, can] = [at.client("Ela Demir"), at.client("Can Kaya")];
  const [exam, session] = [at.service("Muayene"), at.service("Seans")];
  at.book(ela, exam);
  at.book(can, session, { startsAt: `${todayIso()}T16:00` });
  await at.show(() => (
    <BookingDialog
      ask={{ startsAt: `${workday()}T11:00` }}
      onClose={none}
      onBooked={none}
    />
  ));
  const label = new RegExp(`^${program.term("client")}`, "u");
  await choose(label, /Ela Demir/u);
  at.slow.hold("calendar.usualService");
  await choose(label, /Can Kaya/u);
  expect(isClosed("Randevuyu kaydet")).toBe(true);
  await at.slow.free("calendar.usualService");
  await press("Randevuyu kaydet");
  expect(
    at
      .list("calendar.appointment", { filters: { client: [can.id] } })
      .rows.map((row) => row["service"])
  ).toEqual([session.id, session.id]);
});

test("gives the hour of a plan's item to its own person alone", async () => {
  const at = clinic();
  const ela = at.client("Ela Demir");
  await at.show(() => (
    <BookingDialog
      ask={{ client: { id: ela.id, name: "Ela Demir" }, planItem: "x" }}
      onClose={none}
      onBooked={none}
    />
  ));
  expect(
    screen.getAllByLabelText<HTMLInputElement>(
      new RegExp(`^${program.term("client")}`, "u")
    )[0]?.readOnly
  ).toBe(true);
});

/** A charge written to a file. */
const charge = (at: ReturnType<typeof clinic>, client: Row, of: Row): string =>
  at.call<{ id: string }>("billing.charge.add", {
    client: client.id,
    product: of.id,
    quantity: 1,
  }).id;

test("makes a payment plan only of what is owed and shown", async () => {
  const at = clinic();
  const client = at.client("Ela Demir");
  charge(at, client, at.service("Muayene"));
  at.slow.hold("billing.plan.preview");
  await at.show(() => (
    <InstalmentPlanDialog
      client={{ id: client.id, name: "Ela Demir" }}
      onClose={none}
      onDone={none}
    />
  ));
  expect(isClosed("Ödeme planını yap")).toBe(true);
  await at.slow.free("billing.plan.preview");
  expect(isClosed("Ödeme planını yap")).toBe(false);
  at.slow.hold("billing.plan.preview");
  fireEvent.change(screen.getByLabelText(/^Taksit sayısı/u), {
    target: { value: "5" },
  });
  await settle();
  // The last terms' instalments are not shown as these ones'.
  expect(screen.queryByRole("table", { name: "Taksitler" })).toBeNull();
  await at.slow.free("billing.plan.preview");
  expect(screen.getAllByRole("row")).toHaveLength(6);
});

test("says what a payment plan lacks, and offers no second try of it", async () => {
  const at = clinic();
  const client = at.client("Ela Demir");
  charge(at, client, at.service("Muayene"));
  await at.show(() => (
    <InstalmentPlanDialog
      client={{ id: client.id, name: "Ela Demir" }}
      onClose={none}
      onDone={none}
    />
  ));
  fireEvent.change(screen.getByLabelText(/^Peşinat/u), {
    target: { value: "99999999" },
  });
  await settle();
  expect(screen.queryByRole("button", { name: "Yeniden dene" })).toBeNull();
  await press("Ödeme planını yap");
  expect(text()).toContain("Peşinat toplam borçtan küçük olmalı.");
  fireEvent.click(screen.getByRole("checkbox"));
  await settle();
  await press("Ödeme planını yap");
  expect(text()).toContain("Ödeme planına girecek borcu seçin.");
});

/** Two institutions, each with a share of its own person's charge. */
const institutions = () => {
  const at = clinic();
  const exam = at.service("Muayene");
  const made = ["AXA", "Allianz"].map((name) => {
    const institution = at.institution(name);
    const account = institution["account_id"] as string;
    const client = at.client(`${name} hastası`);
    at.add("party.coverage", {
      client: client.id,
      institution: institution.id,
      policy_no: name,
    });
    at.add("services.coverage-rule", { institution: account, rate: 7000 });
    const encounter = encounterOf(
      at,
      at.book(
        client,
        exam,
        name === "AXA" ? {} : { startsAt: `${todayIso()}T16:00` }
      )
    );
    at.call("encounters.close", {
      encounter,
      services: [{ service: exam.id, quantity: 1 }],
    });
    return { id: institution.id, account, name };
  });
  return { ...at, axa: made[0]!, allianz: made[1]! };
};

test("invoices the charges of the chosen payer alone", async () => {
  const at = institutions();
  const waiting = at
    .call<{ charge: string }[]>("billing.invoice.waiting", {
      account: at.axa.account,
    })
    .map((each) => each.charge);
  expect(waiting).toHaveLength(1);
  await at.show(() => (
    <InvoiceDraftDialog
      accounts={[
        { id: at.axa.account, name: "AXA" },
        { id: at.allianz.account, name: "Allianz" },
      ]}
      charges={waiting}
      onClose={none}
    />
  ));
  expect(text()).toContain("1 ücret, toplam");
  at.slow.hold("billing.invoice.waiting");
  fireEvent.click(screen.getByLabelText("Kimin payı"));
  fireEvent.click(await screen.findByRole("option", { name: "Allianz" }));
  await settle();
  expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
  expect(isClosed("Taslağı hazırla")).toBe(true);
  await at.slow.free("billing.invoice.waiting");
  expect(isClosed("Taslağı hazırla")).toBe(false);
});

test("shows and prints an institution its own statement", async () => {
  const at = institutions();
  const month = todayIso().slice(0, 7);
  await at.show(() => <StatementPage id={at.axa.id} month={month} />);
  expect(text()).toContain("AXA hastası");
  at.slow.hold("billing.institution.statement");
  await choose(new RegExp(`^${program.term("institution")}`, "u"), /Allianz/u);
  expect(text()).not.toContain("AXA hastası");
  expect(screen.queryByRole("button", { name: "Yazdır" })).toBeNull();
  await at.slow.free("billing.institution.statement");
});

test("collects what is owed now, not what was owed before the payment", async () => {
  const at = clinic();
  const client = at.client("Ela Demir");
  charge(at, client, at.service("Muayene"));
  const { accountId } = at.file(client.id);
  await at.show(() => <AccountTab account={accountId} />);
  await press("Tahsil et");
  at.slow.hold("party.account.state");
  await press(/^(Tahsil et|Tahsilatı kaydet|Kaydet)$/u);
  const collect = within(screen.getByRole("dialog")).queryByRole("button", {
    name: /Tahsil/u,
  });
  if (collect !== null) fireEvent.click(collect);
  await settle();
  expect(at.list("billing.payment").total).toBe(1);
  expect(isClosed("Tahsil et")).toBe(true);
  await at.slow.free("party.account.state");
  expect(screen.queryByRole("button", { name: "Tahsil et" })).toBeNull();
});

test("sells a package at its own price", async () => {
  const at = clinic();
  const exam = at.service("Seans");
  for (const [name, price] of [
    ["On seans", 50_000_000],
    ["Beş seans", 30_000_000],
  ] as const)
    at.add("services.package", {
      name,
      service: exam.id,
      sessions: 5,
      sale_price: price,
    });
  const client = at.client("Ela Demir");
  await at.show(() => (
    <PackageSaleDialog
      client={{ id: client.id, name: "Ela Demir" }}
      onClose={none}
      onDone={none}
    />
  ));
  const label = new RegExp(`^${program.term("package")}`, "u");
  await choose(label, /On seans/u);
  const price = (): HTMLInputElement => screen.getByLabelText(/^Satış fiyatı/u);
  fireEvent.change(price(), { target: { value: "4500" } });
  at.slow.hold("services.package:get");
  await choose(label, /Beş seans/u);
  expect(price().value).toBe("");
  expect(text()).not.toContain("5.000,00");
  expect(isClosed(new RegExp(`^${program.term("package")} sat`, "u"))).toBe(
    true
  );
  await at.slow.free("services.package:get");
  expect(text()).toContain("3.000,00");
});

test("writes a sale and a receipt with every line that was added", async () => {
  const at = clinic();
  at.product("Krem", { sale_price: 1_000_000 });
  await at.show(() => (
    <>
      <ReceiveGoodsPage />
      <SaleDialog onClose={none} onDone={none} />
    </>
  ));
  at.slow.hold("catalog.product:get");
  const boxes = screen.getAllByLabelText(
    new RegExp(`^${program.term("product")} ekle`, "u")
  );
  for (const box of boxes) {
    fireEvent.click(box);
    await settle();
    fireEvent.click(await screen.findByRole("option", { name: /Krem/u }));
    await settle();
  }
  expect(isClosed("Stoğa al")).toBe(true);
  expect(isClosed("Satışı yaz")).toBe(true);
  await at.slow.free("catalog.product:get");
  expect(isClosed("Stoğa al")).toBe(false);
  expect(isClosed("Satışı yaz")).toBe(false);
});

test("asks the lot of what leaves the stock", async () => {
  const at = clinic();
  const product = at.product("Aşı", { track_lots: true });
  at.call("stock.receive", {
    on: todayIso(),
    lines: [
      {
        product: product.id,
        quantity: 10_000,
        unitPrice: 100,
        vatRate: 0,
        lot: "L1",
        expiresOn: "2030-01-01",
      },
    ],
  });
  at.slow.hold("stock.lot:list");
  await at.show(() => (
    <DiscardDialog
      from={{ id: product.id, name: "Aşı" }}
      onClose={none}
      onDone={none}
    />
  ));
  expect(isClosed("Stoktan düş")).toBe(true);
  await at.slow.free("stock.lot:list");
  expect(screen.getByLabelText("Lot")).toBeTruthy();
  expect(isClosed("Stoktan düş")).toBe(false);
});

test("asks no price for what is used: what is sold is written as a sale", async () => {
  const at = clinic();
  at.product("Krem", { sale_price: 1_000_000 });
  await at.show(() => <UsageDialog onClose={none} onDone={none} />);
  await choose(new RegExp(`^${program.term("product")}`, "u"), /Krem/u);
  expect(screen.queryByLabelText(/fiyat/iu)).toBeNull();
});

test("does not carry one thing's price over to another", async () => {
  const at = clinic();
  at.service("Krem");
  at.service("Şurup");
  await at.show(() => <ChargeAddDialog onClose={none} onDone={none} />);
  const label = new RegExp(`^${program.term("service")}`, "u");
  await choose(label, /Krem/u);
  const price = (): HTMLInputElement => screen.getByLabelText(/^Birim fiyat/u);
  fireEvent.change(price(), { target: { value: "120" } });
  await choose(label, /Şurup/u);
  expect(price().value).toBe("");
});

test("ties a laboratory's work to a visit of its own person", async () => {
  const at = clinic();
  const [ela] = [at.client("Ela Demir"), at.client("Can Kaya")];
  at.book(ela, at.service("Prova"));
  await at.show(() => <LabWorkDialog onClose={none} onDone={none} />);
  const label = new RegExp(`^${program.term("client")}`, "u");
  await choose(label, /Ela Demir/u);
  expect(screen.queryByLabelText("Prova randevusu")).not.toBeNull();
  at.slow.hold("calendar.appointment:list");
  await choose(label, /Can Kaya/u);
  expect(screen.queryByLabelText("Prova randevusu")).toBeNull();
  expect(isClosed("Gönder")).toBe(true);
  await at.slow.free("calendar.appointment:list");
});

test("asks again whether a destruction of another kind is meant", async () => {
  const at = clinic();
  const client = at.client("Ela Demir");
  await at.show(() => (
    <DisposalDialog
      client={{ id: client.id, name: "Ela Demir" }}
      contact={
        at.call<{ contact: { id: string } }>("party.open", {
          client: client.id,
        }).contact.id
      }
      isAnimal={false}
      onClose={none}
    />
  ));
  const sure = (): HTMLInputElement =>
    screen.getByLabelText(/^Geri alınamayacağını biliyorum/u);
  fireEvent.click(sure());
  expect(isClosed("İmha et")).toBe(false);
  const [other] = screen
    .getAllByRole("radio")
    .filter((each) => each.getAttribute("aria-checked") !== "true");
  fireEvent.click(other as HTMLElement);
  await settle();
  expect(sure().checked).toBe(false);
  expect(isClosed("İmha et")).toBe(true);
});

test("opens a file once it is known whether there is a notice to give", async () => {
  const at = clinic();
  at.slow.refuse("consent.notice:list");
  await at.show(() => <NewClientPage />);
  expect(text()).toContain("Okunamadı.");
  expect(text()).not.toContain("yayınlanmamış");
  expect(isClosed("Dosyayı aç")).toBe(true);
  at.slow.allow("consent.notice:list");
  await press("Yeniden dene");
  expect(isClosed("Dosyayı aç")).toBe(false);
  expect(text()).toContain("yayınlanmamış");
});

test("shows the papers of the chosen service alone", async () => {
  const at = clinic();
  const asks = (title: string) => ({
    checklist: [{ title, without_file: false }],
  });
  at.service("Muayene", asks("Rapor"));
  at.service("Seans", asks("Sevk"));
  const client = at.client("Ela Demir");
  await at.show(() => <DocumentsTab client={client.id} />);
  const label = new RegExp(`^${program.term("service")}`, "u");
  await choose(label, /Muayene/u);
  expect(text()).toContain("Eksik");
  at.slow.hold("services.checklist");
  await choose(label, /Seans/u);
  expect(text()).not.toContain("Eksik");
  await at.slow.free("services.checklist");
  expect(text()).toContain("Eksik");
});
