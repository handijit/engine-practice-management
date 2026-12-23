# @handijitcom/engine-practice-management

The Klinik ve danışan engine of Han Dijit desktop programs. A program on it is a sector file and four
one-line entries; everything a user sees and every rule of the data comes from here.

| Entry         | Where it runs    | What it has                                                     |
| ------------- | ---------------- | --------------------------------------------------------------- |
| `.`           | everywhere       | `definePracticeProgram`, records, words, channels, output names |
| `/sqlite`     | the data process | `createPracticeDataHost`, the migration chain                   |
| `/react`      | the page         | `PracticeProgram`, the whole program                            |
| `/main`       | the main process | `practiceProgramOptions` for app-kit's `startProgram`           |
| `/preload`    | the preload      | `exposePracticeProgramBridge`                                   |
| `/testing`    | tests            | `createTestWorld`                                               |
| `/styles.css` | the page         | the one stylesheet a program imports                            |

`host/src` is a whole program on the engine and shows each entry's use.

## What a program must know

- **No login.** Whoever opens the computer's session sees every file. The program says it under Ayarlar >
  Yedekleme and in Yardım; a program's own pages say it too.
- **Encrypted.** The data, its journal, the documents and the backups are encrypted with a key of the computer. The
  recovery code printed at the first start is the only way in on another computer.
- `definePracticeProgram({ clients })` says whose files they are: `"people"` or `"animals"`; `hasGroups` adds the
  couple, family and group files. Both are the sector's choice, not the user's.
- A printed consent form needs the risks the doctor writes; a retention period has no ready value.

## Extending it

A sector gives its part through `definePracticeProgram` and these places (`lib/sqlite/hooks.ts`):

- `timeline`, `clientSummary`: a file's history and summary.
- `staffWork`: what waits for a leaver and its handover.
- `fileUses`: a file something is kept of is not removed.
- `dossier`: the sheets of a person's own request (KVKK art. 11). Every table with a client goes here.
- `disposalHolds`, `disposalGroups`: what keeps a file from destruction, and the rows that go or stay with it.
  Destruction refuses while a table that names the person is claimed by nobody.
- `events`: `practice.client.merged`, `practice.consent.withdrawn`.
- `sector.setup`: the ready lists of a new file, written before the first start is asked.
- `sector.reports`, `sector.sampleParts`; tables with engine-kit's `defineSectorSchema`; what a setup or a sample
  writes goes through `createSectorWriter`.
- `slots` of `PracticeProgram`: the sector's parts on the engine's screens.
- A merge: a table whose rows name a client is moved by `movers` in `lib/sqlite/services.ts`;
  `__tests__/scenarios/merge-audit.test.ts` fails until it is.

## Good to know

- A form's answers are read through the service: they stand in `dynamicform_response.answers`, and
  `dynamicform_answer` stays empty.
- The top bar's search is a query of its own (`lib/sqlite/search.ts`): the records' lists join the account and count
  every page.
- A yes/no field reads `null` as no: where "not said" matters, the field is a choice.
- `party.client`'s row `version` is the card's; `party.open` answers `custom.version` for `party.custom.save`.
- `forms.response.answer` fills the normal answer of a question that is not named; `null` leaves it empty.
- `consent.record:save` takes `decision` (`given` / `refused`); an empty one is refused.
- The documents of a destroyed file go after `retention.run.get` says the run is over (`purgeFiles` of
  `lib/main/attachments.ts`), asked by the page.
- The attachments service opens with the key: nothing at the quit may wait for it (`atQuit`).
- `--use-mock-keychain` remembers no key: a program started again on a folder asks for the recovery code.
- `host/out` and `host/out-animals` are two builds of one host; `npm run test:host` builds both.

## Room

A file holds up to 1,900 MiB of data, the attachments not counted. 21,000 files with 210,000 encounters and 420,000
appointments take 1,879 MB, open in 5.6 s and keep 2.5 GB of memory (2.9 GB while a copy is written): the programs
ask for a computer of 8 GB at least and recommend 16 GB. An encounter takes about 9 KB, a form of 20 answers 2.7 KB.

## Commands

- `npm run dev`: the host program (every module on), its screens reloading as they change.
- `npm run verify`: lint, layers, types, tests at 100 %, build, build checks, sizes and the
  smoke test of the packed package.
- `npm run test:host`: the host built and driven in Electron: its tasks and the QA gates.
- `npm run dist:dir`: the host as an installed program would be, in `host/dist` (not packed).

The version stays 0.x while the engine is written; a push to `master` is then verified and never
published. Version 1.0.0 is the first release.
