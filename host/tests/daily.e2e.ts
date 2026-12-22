// The practice's daily tasks (ux/practice-management.md section 3), done by clicks and counted:
// each stays in its budget. The report goes to host/qa-report/tasks.
import { join } from "node:path";

import {
  assertQaPassed,
  defineQa,
  electronHooks,
  runQa,
} from "@handijitcom/qa";
import { test } from "@playwright/test";

import { PROGRAM } from "../program";
import { DAILY_SCREENS, DAILY_TASKS } from "./daily-tasks";
import { answerDialogs } from "./drive";
import { launchHost, passFirstStart } from "./launch";

test("the daily tasks stay in their click budgets", async () => {
  test.setTimeout(20 * 60_000);
  const { app, page, folder } = await launchHost();
  await passFirstStart(page, { company: "Demir Klinik", isSample: true });
  await answerDialogs(app, { open: "", save: join(folder, "fatura.xml") });
  const report = await runQa(
    page,
    defineQa({
      app: { name: PROGRAM.name, surface: "desktop", ...electronHooks(app) },
      routes: DAILY_SCREENS,
      viewports: [{ width: 1280, height: 800 }],
      themes: ["light"],
      tasks: DAILY_TASKS,
    }),
    {
      out: join(import.meta.dirname, "../qa-report/tasks"),
      checks: ["tasks"],
    }
  );
  await app.close();
  assertQaPassed(report);
});
