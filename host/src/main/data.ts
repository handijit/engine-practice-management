// The host's data process (Electron's utility process).
import { serveDataProcess } from "@handijitcom/data/electron";
import { createPracticeDataHost } from "@handijitcom/engine-practice-management/sqlite";

import { PROGRAM } from "../../program";
import { sampleOf } from "../../sample";

declare const __DOCUMENT_CSS__: string;

serveDataProcess(
  process.parentPort,
  createPracticeDataHost({
    program: PROGRAM,
    stylesheet: __DOCUMENT_CSS__,
    sector: { sample: sampleOf(PROGRAM.clients) },
  })
);
