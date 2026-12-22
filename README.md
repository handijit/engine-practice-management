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

## Commands

- `npm run dev`: the host program (every module on), its screens reloading as they change.
- `npm run verify`: lint, layers, types, tests at 100 %, build, build checks, sizes and the
  smoke test of the packed package.
- `npm run test:host`: the host built and driven in Electron: its tasks and the QA gates.
- `npm run dist:dir`: the host as an installed program would be, in `host/dist` (not packed).

The version stays 0.x while the engine is written; a push to `master` is then verified and never
published. Version 1.0.0 is the first release.
