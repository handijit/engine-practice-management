# Progress of engine-practice-management

Deleted when the engine is ready for its first release. The contract is program-docs
`engines/engine-practice-management-doc.md`, the screens `ux/practice-management.md`; the fixed texts live in the
engine.

## Done

Every module of the document, its screens, the menu, the guided tours (the general one and G1 to G9) and the texts.
The scenarios S01 to S10 and S12 to S22 have tests or a measurement; S11 (diet plan totals) belongs to the diet
program, which brings the food library.

## Hooks the modules and programs plug into (`lib/sqlite/hooks.ts`)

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

- The last qa run of both hosts, the click budgets of the daily tasks and the volume of S17 with encounters and
  appointments: the numbers go below when they are measured.
- `@handijitcom/ui` 4.21.0: the calendar's event says its hour in its body (`isTimeInBody`), as in engine-salon.
- `DocumentPreview` does not fit a landscape page to its width (app-kit).

## Measured

- 50,000 files (22.12.2026, encrypted file, a busy computer): the top bar's search about 0.1 s, a file's page under
  10 ms, its list 0.2 s, the widest report 0.6 s.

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
