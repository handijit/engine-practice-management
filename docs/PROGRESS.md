# Progress of engine-practice-management

Deleted when the engine is ready for its first release. The contract is program-docs
`engines/engine-practice-management-doc.md`, the screens `ux/practice-management.md`, the fixed texts
`metinler/practice-management.md`.

## Done

`core`, `party`, `attachments`, `consent`, `forms`, `staff`, `services`, `retention`, `outputs`, `transfer`, `sample`,
`shell`, and of `dashboard` what these need: records, invariants, operations, outputs, reports, screens. Every
table of section 3.1 and every domain package's is in the first migration.

## Hooks the next modules plug into (`lib/sqlite/hooks.ts`)

- `timeline`, `clientSummary`: a file's history and summary; appointments, encounters and payments add theirs.
- `staffWork`: what waits for a leaver and its handover; calendar, plans and followups add theirs.
- `fileUses`: a file a module keeps something of is not removed.
- `dossier`: the sheets of a person's own request (KVKK art. 11). Every new table with a client goes here.
- `disposalHolds`, `disposalGroups`: what keeps a file from destruction, and the rows that go or stay with it.
  Destruction refuses while a table that names the person is claimed by nobody.
- `events`: `practice.client.merged`, `practice.consent.withdrawn`.
- Screens: `slots` of `PracticeProgram` (`lib/react/slots.tsx`).
- A merge: a table of a package whose rows name a client moves by `movers` in `lib/sqlite/services.ts`;
  `__tests__/scenarios/merge-audit.test.ts` fails until it does.

## Open

- The data side of every module is written; the screens of slice 2 and the whole menu are to come.
- Guided tours (TASARIM section 11), before the last qa run: `lib/react/tours.ts` with the general tour and one for
  each task of ux section 3 (G1 to G9), given to `ProgramFrame tours`; the pattern is engine-workforce-and-hr's.
  `qa.e2e.ts` runs them with `tours: { open }`.
- `@handijitcom/qa`, once 3.12.1 is on npm and its tree is clean: a program that gives no tour is a finding, and a
  step's target must be pressable, not only visible (`tour.step-missing` checks presence already). Tried on an engine
  with tours (service, workforce) and on one without.
- `account-statement` is `party`'s output; `billing` adds how its documents are named (`statementSources`).
- A module that locks a day or a period (`billing`, `encounters`) gives the lock to `beforeWrite` of
  `createEngineDataHost` too, or "Geri al" changes a locked record; a test proves the refusal.
- Of section 3.4 the invariants 1, 2, 3 and 6 wait for their modules.

- S17 at 50,000 files (22.12.2026, encrypted file, a busy computer): the top bar's search about 0.1 s, a
  file's page under 10 ms, its list 0.2 s, the widest report 0.6 s. Encounters, appointments and the calendar's
  week are measured with their modules.

## Pitfalls

- The top bar's search is a query of its own (`lib/sqlite/search.ts`): the records' lists join the account and
  count every page, which is five times slower.
- A yes/no field reads `null` as no: where "not said" matters, the field is a choice.

- `--use-mock-keychain` remembers no key: a host started again on a folder asks for the recovery code.
- `party.client`'s row `version` is the card's; `party.open` answers `custom.version` for `party.custom.save`.
- `forms.response.answer` fills the normal answer of a question that is not named; `null` leaves it empty.
- The purge of a destroyed file's documents runs after `retention.run.get` says the run is over
  (`purgeFiles` of `lib/main/attachments.ts`), asked by the page.
- `consent.record:save` takes `decision` (`given` / `refused`); an empty one is refused, the read-only `state` is ignored.
- The attachments service opens with the key: nothing at the quit may wait for it (`atQuit`).
- A form's save button stays open: what is missing goes to `run`'s `problems` (`useSave`), on its field.
- `qa.e2e.ts` runs in parallel: `playwright test --config host/playwright.config.ts qa --fully-parallel --workers 4`.
- `host/out` and `host/out-animals` are two builds of one host; build both before `qa`.
