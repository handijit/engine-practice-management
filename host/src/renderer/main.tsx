import "@handijitcom/engine-practice-management/styles.css";

import type { ProgramBridge } from "@handijitcom/app-kit";
import { createClient } from "@handijitcom/electron/renderer";
import {
  PracticeProgram,
  StayBoard,
} from "@handijitcom/engine-practice-management/react";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { PROGRAM } from "../../program";

/** The vet's half keeps animals overnight, as its program does. */
const slots =
  PROGRAM.clients === "animals"
    ? {
        calendarTabs: [
          {
            id: "stays",
            label: "Pet otel",
            panel: <StayBoard label="Pet otel" />,
          },
        ],
      }
    : {};

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <PracticeProgram
      program={PROGRAM}
      slots={slots}
      bridge={createClient() as unknown as ProgramBridge}
    />
  </StrictMode>
);
