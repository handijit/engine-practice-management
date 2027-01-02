# Changelog

All notable changes to this package are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the package follows
[Semantic Versioning](https://semver.org/).

## [1.3.1] - 2027-01-02

### Changed

- Needs app-kit 8.40.1, ui 4.36.3, domain-treasury 3.21.2, domain-commercial-document 2.32.2 and domain-commission 1.8.1.

### Fixed

- A long name or description takes a second line in every list and record with amounts: clients, animals and their
  owners, institutions, services, products, goods received, laboratory work, charges, plans and the till's movements. At
  1280 pixels the amounts beside it stay in the window.

## [1.3.0] - 2026-12-31

### Added

- Every page stands in a tab that stays as it was left: its search, its days and what is half typed. A record's tab is
  called after whose it is; the page of a deleted record goes back to its list, and nobody destroyed is named by a tab.
  The figures stand under every page and open their lists; "Gizle" covers the amounts. Needs
  React 19.2.
- What waits at an institution is said apart from what the person owes: `open` of a charge and of an encounter is the
  person's, `institution_open` the institution's, on a line of its own under "Kalan" ("Kurumda 600,00 TL"). The
  instalment plan offers only what the person owes.
- `rowActions`: the column of a row's own buttons. It keeps its place at the end while the table scrolls sideways.
- The figure `institutions` ("Kurum alacağı"): what the institutions owe together, opening Kurumlar. The count of open
  files is called by the program's own word ("Aktif öğrenci"); the term `bar.active` is gone.
- The Hakediş report says where its months are computed.
- The step that ends an encounter says who will owe how much before it is pressed: each service's unit price (it can be
  written there), what comes off a package and how many stay, what the institution pays, what the desk charged already.
  A product given by hand is written to the debt where it has a price; one press takes it off. It asks before it ends
  with nothing charged, with a report nobody pays for, and with more used than the stock has (`encounters.closing`,
  `encounters.preview`).
- "Bitti" of an appointment and of an admission opens the same step; neither ends any more without its charge.
- An encounter's note writes itself, as a box is left and a moment after the last letter.
- Cancelling work somebody paid for asks what becomes of the money, "Geri verdim" or "Hesabında kalsın": an appointment
  with a deposit, an encounter, a package, a charge. The reason may stay unsaid (`details.ask: "money"`).
- "İptali geri al" for an appointment, an encounter and a package. A finished encounter is cancelled in one step.
- "Para geri ver" on an account in credit (`billing.credit.refund`) and "Ödeme yap" on the account of a laboratory or a
  supplier. A refund written by mistake is taken back.
- Money above the debt, and cash the till does not have, are questions; the second press is the yes.
- A plan's item that was accepted can be given up or decided again, and one written by mistake is deleted, with
  "Geri al"; the instalments follow (`plans.decide`: `undecided`).
- "Fiyatlarınızı yazın": the ready services' prices are the practice's own before they are written to anybody.
- An appointment is moved to another person, several are cancelled together, and somebody without a file is added where
  the appointment is given. The only member of staff there is, is chosen. An hour that has passed is said.
- A file opened by mistake is deleted while it is empty. "Vefat etti" closes the file's hours and calls, and is taken back.
- What was sold comes back to the stock with its charge's cancellation. The last day end can be opened again. The usual
  kinds of expense are ready.
- A plan given by mistake is prepared again (`plans.takeBack`); a revision given up leaves the plan before it in force. A
  sector says what looks forgotten in a plan before it is given (`hooks.planConcerns`) and refuses what cannot be planned
  (`hooks.planItemRules`).
- A height in metres is read in centimetres. A second value of a day, and a weight or height far from the last, are asked
  about (`forms.measure.save`: `accept`).
- "Randevusuz gelen" in the daily report.
- For a sector's operations: `charges`, `cancelWork`, `sessions` (a session charged to the family passes to a report, and
  back), `hours` and `stock`.
- The figures of the strip under every page: a program names them (`definePracticeProgram`: `bar`) and `dashboard.bar`
  reads each of the very list it opens. "Borçlular" says what is owed in all.
- A paper's file is called by whose it is, what it is and its number or days ("ayse-demir-hesap-dokumu-…"), the PDF and
  the Excel file alike. It never says a plan's own title, a service or a diagnosis. Needs app-kit 8.32.0.
- The practice's bank accounts (Ayarlar › Kurum bilgisi) are printed under an institution's statement.
- "İskonto" on the whole of a work, as an amount or a share ("%10"): on a charge or several, on a plan, at an encounter's
  end and at a sale; written in the list's own cell too. It adds to the discounts of the lines, never passes the total,
  and is said under the lines of the invoice, the quote and the plan's paper (`billing.discount.set`,
  `plans.discount.set`; migration step 9). The sums of the works before stay as they were.
- "Borç yaz" on the page of a client, an owner or an institution: a debt that comes from no work, with its day and what
  it is for. It is corrected and deleted from the statement, and either is taken back (`party.charge`, `.open`,
  `.change`, `.reverse`). Needs app-kit 8.32.0.
- "Kayıtsız müşteri" at "Ürün sat": something sold to whoever has no file is paid at once and leaves no debt
  (`stock.sell`: `client: null` and `method`). "Ürün sat" is on the stock's page too.
- The lists say more: who, their phone, what was done, the amount, what is paid and what is left.
- A day end 1.000 TL or more away from the count is asked about (`large_difference`).
- A receipt says the payer's phone and what the money is for ("Ne için": the works it closed, and whose they are when
  somebody else pays). A plan's paper says the person's phone and its day. No paper has a box with nothing in it, and the
  papers of a whole file have a line only for what is written.
- An account's statement says of each row what it is, its number, whose it is where the account pays for several, what was
  done and how the money came; what was paid is written below zero. The screen, the paper and Excel have the same columns.
  Needs domain-party 1.28.0.
- `lowerText`: a name inside a sentence keeps its abbreviations ("Yeni BEP").

### Changed

- Peers app-kit ^8.36.6, data ^2.20.0, domain-commission ^1.8.0 and domain-employee ^1.11.0.
- A commission is paid though the till does not have the money, once that is said and agreed to
  (`commission.period.pay`: `accept`).
- The balance in the animals' list is headed "Hesap", as in the owners' list.
- The size budgets are measured again (index 50.2 kB, sqlite 192.9 kB, react 160.3 kB): the step that ends an encounter,
  debts written by hand, instalments that follow their work, the statement and the money of a cancellation made the
  package grow.
- A record is chosen in the box itself (ui 4.32.0). Somebody who is not in the list is added only by pressing the row
  that says so; going on to the next field adds nobody.
- The open tab of a service's, a member of staff's, a form's, a form template's and an encounter's page is in its route
  (`tab`), as on the other pages: "Geri" comes back to it.
- Takvim is one page: the appointments stand under the same row of tabs as the waiting list, the places and the rules,
  so that a count stays where it is on every tab, and is read again after an appointment changes.
- The buttons over the course of the measurements begin with what changed, so that the page opens on the first of them.
- An account and an institution's statement open with everything there is, the newest first; the days are chosen when
  wanted (Bugün, Bu ay, Geçen ay, Bu yıl, Geçen yıl or two days, one end alone too), and what was carried over is said only then (`billing.institution.statement`, `.print`:
  `from` and `to` optional).
- In an account's statement, on paper and in Excel, work paid in instalments stands on its own day at its own amount.
  The move of its debt to the instalments and back, which adds up to nothing, is not shown; a price that changed is. The
  instalments still to be paid have a table of their own under it: day, amount, paid, left.
- No invoice says what its account owes from before; the account's statement does. An invoice printed until now is
  printed again as it was (`accountLineOf` is gone).
- A month without a commission says where the rate is written: "Personel › Kurallar".
- "Borçlular" of the clients' page is of people; institutions are on their own (`party.account.debtors`: `institutions`).
- One "Bilgileri düzenle" on a file, its contact details with it. Appointments to come stand apart from the past ones.
- A plan is changed with "Planı değiştir"; "sürüm" and "faz" are no longer said. A plan agreed in part shows both sums.
- Today's appointments stand above the first steps. "Gelmedi" stays in the day's list.
- Refused hours of a series with the same reason are one line.
- A laboratory's work is tied to the plan's only open item by itself, and says what it means when it is tied to none.
- The session sheet is called by the program's own word ("Muayene föyü").
- A collection suggests what is owed now, and pays it before the instalments of the months to come.
- The instalments of a plan can be cancelled with payments made; the dialog says what stays owed.
- An account shows what was cancelled and the line that took it back; the printed statement does not.
- "Kullanım yaz" asks for no price; what is sold is written with "Ürün sat". The usages before keep theirs.
- "Branş" is no longer asked of the staff; what was written before is still on the person's page.
- `billing.charge.change`: `discount` is an amount or a share (`Discount`), or null.
- "VAT column" is no longer a choice of a quote's paper: VAT is said once, under the lines, on every paper.
- A receipt written by mistake is taken back though the till no longer has the money.

### Removed

- Operations no program and no screen called: `calendar.waitlist.candidates` and `calendar.waitlist.offer`
  (`calendar.cancel` says who waits for the hour), `consent.check` (`consent.state`), `forms.score`
  (`forms.response.get`), `reception.finish` and `services.price.resolve`.

### Fixed

- What was given up of a plan is in none of the plan's totals: its list, its page and phases, its paper and the file's
  Excel sheet say the same sum, and 0,00 TL when all of it was given up. The item keeps its row and its amount there; the
  Excel sheet says each item's decision ("Karar"). Taking the decision back brings the sum back.
- "Plan kabulü" says each thing on its own day: what was shown, what was agreed to, and a new column "Sonradan
  vazgeçilen" for what was given up after it was agreed to. A month gone by keeps its figures when a work is given up,
  taken back, priced anew or carried to the plan's next version; a yes and a no of one day leave nothing. The days are
  kept in `practice_plan_item_decision_day` (migration step 9); a file of before keeps every figure on the day it was
  said of.
- A drawer or a window closes before a link in it opens another page (the client, the institution, the invoice, the
  file a merge was asked about): it was found over its page on coming back. `useOpen` takes the window's `onClose`.
- What is typed the moment a window opens stays: "Ölçüm gir" gives the focus to the first measure as it is drawn, no
  longer a moment later, when it took it from another field; "Bitir" asks for a service's price once it is known who
  pays for it, as one paid from a package has none.
- "Fatura hazırla" closes the charge it was asked in: whoever comes back to the list does not find it open.
- The statement of a supplier or a laboratory opens after a payment to it.
- A service's consent texts keep what is being typed when its row changes elsewhere meanwhile, such as its price in the
  list.
- "Geri al" of a debt written by hand is the last change's alone: the message of an earlier one closes, and pressed after
  the debt was changed elsewhere it writes nothing and says so (`party.charge.change`, `party.charge.reverse`: `left`).
- A goal's progress, a plan's revisions, the last payment day of a charge and the removal of somebody's data read only the
  rows they are about; each went through a whole table. The tests explain every question they ask and refuse one that
  reads a whole table for every row.
- The sheet of an encounter is called as the program calls it, on paper and as a file ("Muayene föyü"), and an animal's is signed by its owner; one finished on
  another day has its start only, never an hour that comes before it.
- The names in one cell of a list or a report (a visit's services, a product's lots) stand in the order they were written;
  it was left to the database.
- A choice says a price only where money is written: a charge, a sale, a package, an encounter's end, a plan. It no longer
  stands in the procedure's consent, an appointment, the wanted papers, the stock's use and the receiving of goods.
- An encounter opened again keeps what was done: its services, the price, the discount, the payer and the payment day
  written by hand, and the products it had used with their prices. In every version published so far the next end wrote
  the price list's of that moment, or nothing (migration step 9: `practice_encounter.supplies_json`). Work charged at the
  list's price keeps the price of its own day too, though the list changed meanwhile, unless another institution pays.
  What was charged before is not touched.
- The service an encounter is named after is offered when nothing else says what was done.
- A price agreed again in a plan's new version changes the instalments and the debt too; they stayed at the old price.
- Work whose debt its instalments wrote is not counted again in what an encounter's end says is owed.
- An instalment plan given up goes back to the work's own debt on that day; the days between said that nothing was owed.
- Nobody is called for the sessions left in a package that was cancelled.
- A sold package goes with its instalments, and comes back at its whole price (`practice_charge.full_total`).

## [1.2.12] - 2026-12-28

### Added

- "KDV istisna kodu" (GİB's list) on a service, a package and a product whose own VAT rate is 0. It goes on the draft
  invoice by itself.
- "Faturayı kes" of a draft with lines without VAT and without a code asks for the code once, writes it on all of them
  and issues the invoice. "Diğer işlemler" of the draft writes or changes it beforehand, line by line where the reasons
  differ (`billing.invoice.exemption`). A charge that was already written at 0 % can be invoiced this way. No code is
  suggested.

### Fixed

- A renamed client, institution, laboratory or supplier is called by the new name in charges, goods receipts, laboratory
  orders, the file's history and the reports too. Old files are put right once, as they are opened. An issued invoice, a
  payment and its receipt keep the name of their day.
- A draft invoice follows its card. When two files were joined it stayed made out to the one that was gone, with its
  address and tax number, and could be issued so; a card corrected later was not corrected on it either. The name of the
  file on the lines of an institution's draft follows too. Taking the merge back gives each draft its own card again,
  and the drafts of an earlier version are put right as the day begins. What was issued does not change.
- Opening a file writes nothing by itself: the information note and the appointment card had two papers under one
  template, and each start wrote both again as new revisions.

## [1.2.11] - 2026-12-27

### Fixed

- "Geri al" of an import no longer takes away a person of the staff who has been named since: in a file, an encounter, a
  charge, a plan or an appointment. They stay, with the reason "Sil" gives, and those nobody named go. Every record that
  is read from a file is held by the same uses in both.
- A file where such a person is gone already opens under their name: the encounter, the charge, the plan and the
  appointment say who it was.
- A service that a planned appointment, an open item of a plan or the waiting list still needs is not removed: its
  charge could not be written when the work was done. The same holds for a laboratory whose work has not come back, and
  for a person of the staff with an appointment. What was removed before is named where it is needed, with where to bring
  it back from: "“Dolgu” silinmiş; önce Silinenler'den geri getirin."
- A file that was in a group or a couple which is removed can be removed. The group comes back only with everyone in it:
  the one whose file is gone is named.
- An import of many rows is taken back quickly in a large file too: what names a record is found by an index. The file gets
  the indexes when it is opened; no record changes.
- "Ödeme planını yap", "Taslağı hazırla" and an invoice's return say it when nothing is chosen; the press did nothing. A
  down payment larger than the debt is said on its field, no longer as a read to be tried again.

## [1.2.10] - 2026-12-27

### Fixed

- "Bitir" writes the work of a planned appointment again. The window that ends an encounter could not read the items of
  the client's plan and did not say so: the encounter ended without its service and without a charge, and the item
  stayed open in the plan. Now the items of the plan are listed, the one the appointment was given for comes ticked,
  its charge is written and the plan goes on. Encounters that ended before are left as they are: the item is marked
  "Yapıldı" on the plan's page, which writes its charge.
- Nothing is saved with what was read for the choice before. When the client, the payer, the service, the product, the
  package or the institution is changed, the window waits for what belongs to the new one, by the button, by Enter and
  by ⌘↵ alike; a read that failed is said there, with "Yeniden dene". This holds in admission, booking, ending an
  encounter, the sale of a package and of goods, payment plans, invoices, stock use and disposal, laboratory works,
  consents, measurements, forms, merging, new files, goods received and the account statement.
- An appointment is admitted only under the file it was given to; another file is refused with the reason.
- A price typed for one product or package is not carried over to the next, and a disposal is confirmed again when its
  method is changed.
- The note of an encounter stays on the screen while it is read again after "Kaydet", and what is typed meanwhile is
  kept.

### Changed

- Peers app-kit ^8.27.0, domain-employee ^1.8.1 and domain-treasury ^3.18.3.

## [1.2.9] - 2026-12-27

### Fixed

- The invoices without an e-document, and the quotes of a plan or by what was decided, are listed as fast after years
  of work: the documents are asked for them, not every paper read one by one. What is listed is as it was. Needs
  `@handijitcom/domain-commercial-document` 2.27.0.
- The measurements of one person come at once however many years are asked for: they begin from who is searched for.

## [1.2.8] - 2026-12-26

### Fixed

- "Gün sonu yap" opens as fast after years of work as in the first month: what is unpaid is asked of the open debts and
  what was paid by card of the days since the last count, not of every charge and every payment. What it says is as it
  was.

## [1.2.7] - 2026-12-26

### Fixed

- A row that prints or reads before it opens (a day end, a quote of a plan, a published consent text), "Aramadan kapat"
  of a follow-up's menu, the account statement's print and Excel and a commission's print are at work until the answer
  and take no second press. A consent text that cannot be read says why.

### Changed

- Peers app-kit ^8.25.2, ui ^4.26.1, domain-commission ^1.6.2 and domain-commercial-document ^2.26.1.

## [1.2.6] - 2026-12-26

### Fixed

- A button that writes or prints by the press alone says it is at work until the answer and takes no second press: the
  steps and the other actions of an encounter, a visit, a client, a plan, a laboratory work and an invoice, the rows of
  the reception and of the records, and the printing of the calendar, a statement, a consent and a form.

### Changed

- Peer app-kit ^8.25.1.

## [1.2.5] - 2026-12-26

### Fixed

- A month's commission opens without reading the whole file: what it may say something new of (charges, works of a plan,
  collections, invoices and their cancelling, sessions of a package, laboratory costs) is found by its day or by when it
  was written. What is paid is as it was. Migration step 7 adds the indexes, on the packages' tables too, under the
  engine's own names.

### Changed

- "Gün sonu" is one screen (domain-treasury 3.18.0): the count, the difference and its reason stand together, and
  "Kasayı kapat" closes the day.
- Peers domain-commission ^1.6.1 and domain-treasury ^3.18.0.

## [1.2.4] - 2026-12-26

### Changed

- "İşlem rıza formu" is one screen: the texts open under the service once it is chosen. What is printed, what it asks
  for and what it refuses are as they were. Another service brings its own texts alone: what was written for the one
  before, its estimated cost and its texts while the next ones are read are neither shown nor printed.
- "Ayın hakedişini hesapla" is one screen (domain-commission 1.6.0): the month's shares are shown at once and written
  only by "Hakedişi onayla".
- Peer domain-commission ^1.6.0.

## [1.2.3] - 2026-12-26

### Fixed

- What a report says of a day gone by stays as it was, whatever is done after it:
  - The work of an encounter is written on the day it is closed (income, debt, what was used); an encounter left open
    until another day wrote it on its first day. One entered for an earlier day is still that day's. Opened again on a
    later day and closed, both the taking back and the new writing are that day's.
    `practice.encounter.closed` carries `chargedOn` beside `on`, the day it was held: prices, the policy and the rights
    are of `on`.
  - The fee for not coming, or for giving up too late, is of the day it is said, not of the appointment's.
  - "Doluluk ve iş yükü" reads the hours each day had (`calendarHoursOnSql`), counts a stay on each of its days by that
    day's hours, and keeps a person or a room that is gone since; one that came later is not in the days before.
  - "Kalan haklar" counts a session from the day its encounter was closed, and so does the commission of a session a
    package paid for: one closed after its month was agreed was paid to nobody.
  - Work that turns out to be somebody else's stays the first one's on the days before: "Yapılan iş ve ciro" takes it
    from the first and gives it to the second on the day it is said, and the commission does the same in that day's
    month; an agreed month does not change. Said on the same day, only the last one is named.
- The account's statement on the screen opens with what was owed before its range, as the printed one does.

### Added

- `practice_plan_item_day`: what each day finished of a plan (service, staff, the item's own words, quantity, amount);
  an item opened again is taken off on the day that is said. `practice_charge_day` keeps `staff_id`. One new migration
  step fills both from what the file has.

### Changed

- "Yeni danışanlar" says that "Durum" and "Kayıtlı" are as of today.
- "Kurum alacağı": the column of what is still unpaid is called "Bugün açık".
- Peers app-kit ^8.25.0, domain-scheduling ^1.6.0.

## [1.2.2] - 2026-12-26

### Fixed

- Stok: a product's "Tür" is said in the list again; it read "Seçin" though the product had one. A cell that points
  at another record says the name its column says when the row does not carry it.

## [1.2.1] - 2026-12-26

### Changed

- "Hatırlatılacaklar" goes up to the next day the practice is open, by its hours and its closed days: on a Friday
  Monday's appointments are there too, each with its day. With no open day in 14 days it stays at tomorrow.
  `calendar.reminders.list` answers `from` and `to`.
- A debt that is late in part says how much of it is: on Bugün, in Borçlular and on the file's account.
  `party.account.state` answers domain-party's `overdueAmount` in place of `overdue`.
- An instalment past its day is late on Bugün, in Borçlular, in its report and on the file's account, by its own amount
  alone; the payment plan had not told the account its days. The plans of an older file get them once,
  when it is opened (step 5); amounts, dates and what was reported stay.
- Ctrl+N presses the open screen's new record button, also one not called "Yeni …": Randevu ver, Takip ekle, Ücret
  yaz, Mal kabul yaz. A list tab's `add` takes `isNew`.
- Peers app-kit ^8.23.1, domain-dynamic-form ^1.9.0, domain-party ^1.24.0, domain-treasury ^3.16.1.

## [1.2.0] - 2026-12-25

### Added

- Every table edits its hand-written values in the cell, through the record's own save; a column that is worked
  out, final or a log's says so (`readOnly`), and a record's name opens its page.
- `staff.absence.save`: an absence is written again in its row.
- Ayarlar › Firma › "KDV oranı": `definePracticeProgram({ vatRate })` gives the program's own (20 % otherwise). A
  card, then its group, then the company gives a line its rate.
- A goods receipt keeps its VAT by rate (`practice_goods_vat`), and takes the rate and the kuruş of the supplier's
  paper under its lines. `stock.receive` takes `vatRate` on a line and `vatCorrections`; the sums are domain-commercial-document's.
  Peer domain-party ^1.23.0, domain-commercial-document ^2.26.0.
- `billing.invoice.cancel`, "Faturayı iptal et": an invoice cut by mistake stays in the list as "İptal"; the debt and
  the payments stay, and the work is invoiced again.
- "Fatura alıcısı": an invoice is made out to a firm or a relative while the debt and the payments stay with who
  pays. `billing.invoice.draft` takes `recipient`, `billing.invoice.recipients` lists who may be chosen,
  `billing.invoice.open` gives the `payer`; kept in `practice_invoice_payer`.
- "Birleştirmeyi geri al" on the file that stayed: `party.duplicates.merged` gives the last file merged into it,
  `party.duplicates.unmerge` gives every row back, a person's and an animal's. Refused once the user wrote anything for
  the one file; not offered for a merge an earlier version made. `mergeLeftovers` (`/testing`) checks a sector's tables.
- A charge whose client and institution are merged into one account keeps each its part of the debt, on its own day: the
  charge shows them together, one payment closes both, and a correction or a cancellation takes both. The merge goes
  back as it was.
- The night's look at whom to call runs as domain-party's `contacts.derived`: it does not hold a merge that is taken
  back, and its calls go to their own files. A call somebody made does hold it.
- "Numara ve tarih yeter" (`without_file`) on a paper a service asks for: its number and its last day, both written, stand for
  the file; `services.checklist` names the one that is missing (`lacks`).
- `party.enroll`: a new file with its owner or relative, who pays and the notice, written whole or not at all.
- `calendar.book` takes `accepts`: what the client agreed to of a plan, written with the hour. "Kabul etti, randevu
  ver" on the plan's page.
- The event `practice.encounter.cancelled`.
- `RecordTable`, `closed` (`/react`): a sector's own tables are edited, or closed with their reason, as the engine's.
- Ayarlar › Belge seçenekleri: the logo, the phone, the signature boxes, the VAT column, the photos and a
  closing note, by document. A consent, a notice, a cash count, a destruction record and a session sheet keep
  their signature boxes.
- Ayarlar › Görünüm (the text size) and Yedekleme › Tüm verileri sil come from app-kit 8.16.
- `outputs.keep`: a final document (a decision's consent, a destruction report) is kept as it was given when it is
  printed or saved as a PDF. Looking at it (`outputs.render`, `outputs.merge`) keeps nothing. app-kit 8.18 calls it.
- A printed paper keeps its look (doc-template 1.8): a later theme changes none that is out. The papers of 1.0.0,
  whose look the file does not hold, get that version's (`first-look-1.0.0.ts`).

- "Sil" on a right given by mistake (`plans.entitlement.remove`), while nobody used it; a used one stays and says why.
  "Geri al" brings it back, and a package cancelled before its first use too, with its charge and its payment day
  (`plans.entitlement.restore`, the event `practice.package.restored`).

### Changed

- "Borçlular ve yaşlandırma" (domain-party 1.23), "Lot ve son kullanma" and "Laboratuvar işleri" say today's state and
  no longer ask for a day. What was owed on a past day is on the statement.
- "KDV oranı" is under "Diğer bilgiler" on a card, and may be left empty. A card whose rate was the company's
  follows the company from now on; one with another rate keeps it.
- A choice of a person, a product, a service or a branch offers the ones in use.
- A new file is one screen (`NewRecordPage`): the name, the phone, the birth date and the notice; the rest is under
  "Diğer bilgiler". A child's page asks for the relative as well.
- A visit's first button opens the encounter, which writes that they came; "Geldi, bekliyor" is for the waiting list.
- domain-attachment 2: a document may be written down before its file is there. A consent on paper asks for the file;
  `services.checklist` says `lacksFile`, and asks for
  the file unless the service says the number and the date are enough; the papers of older services ask for it.
- The general tour stops at every item of the sidebar, Ayarlar and Yardım included. A sector's own page gives its
  sentence with `SectorPage.about` (required).
- A printed quote leaves out the "Kod" and "İskonto" columns and the tax and address boxes that are empty.
- `createTestWorld` fails a test whose operation writes outside one transaction (engine-kit 2.25).

### Fixed

- A read-only program opens none of the pages that are a form (a new file, a goods receipt, a stock count, the day's
  end, a month to be counted), from Yardım either; app-kit says why.
- "Kalan haklar" as of a day gone by gave today's rights: what was used, given back, sold or cancelled after the day
  is left out, and a right cancelled since is there. The rights of a file merged since are under the file that stayed.
- A charge changed or cancelled on a later day changed the past: its own day stays as it was in the statement, in "Yapılan
  iş ve ciro", "Kurum alacağı" and "Günlük özet", and the difference is written on the day of the change. Its age and its
  payment day stay. Within its own day it is as if it had always been so. Kept in `practice_charge_day`.
- Money taken back on a later day, an expense's too, is seen on both days: in "Günlük özet", "Gün sonu kasa özeti",
  Tahsilatlar and on the statement (domain-treasury 3.16, domain-party 1.23).
- The lots' stock, a charge's invoices, a microchip and a package's sale are found by their index in a file without
  statistics.
- A refund in Tahsilatlar opened with "Tahsilat bulunamadı."; it opens with its receipt.
- A branch that is no longer used left the list for good; it stays there and can be taken back into use.
- A rule of what an institution pays opened under an id; it is called by the institution and the service.
- A file's sheets give an encounter the hour it began (it was three hours early), and a form filled in between midnight
  and three its own day; so does the list of scale results.
- A share of what was invoiced counted a cancelled invoice, and a period that was agreed was not corrected for it.
- A receipt on an 80 mm roll prints as long as its content (app-kit 8.18.1); it took 297 mm.
- An account's statement prints its name, "Hesap dökümü", beside the letterhead (domain-party 1.16).

## [1.0.0] - 2026-12-24

### Added

- The Klinik ve danışan engine for six programs: people's or animals' files with relatives, owners, institutions and
  groups; the calendar with series and make-up hours; the reception's order; encounters with diagnoses,
  measurements, forms and the clinic's own fields; plans, quotes, packages and sessions; laboratory work; stock by
  lot; charges, collections, instalments, invoices, the till and its day-end count; institutions' shares; staff
  hours, handover and commission; follow-ups and reminders; messages the user sends; printed documents; reports;
  import, export and the sample.
- KVKK: texts with their versions, decisions that are never assumed, a person's own request, retention periods and
  destruction with its record, done again after an older backup is restored.
- The data file, its journal, the documents and the backups are encrypted; the recovery code is printed at the first
  start. The program has no login and says so.
- It records and shows: no dose is worked out, no value is marked as out of range, no score is read.
- The guided tours, Yardım, and the click budgets of the daily tasks.
- A list longer than 100 rows is read on with "Daha fazla göster"; files, papers and sums read their lists whole.
- Requires app-kit ^8.15.1, data ^2.18.0, engine-kit ^2.23.0, domain-custom-field ^1.4.0, domain-dynamic-form ^1.8.0, domain-scheduling ^1.5.0, domain-treasury ^3.13.0 and electron ^2.6.1.
