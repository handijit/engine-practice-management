// A receipt is as long as its content (app-kit 8.18.1): both document channels, asked directly, in a
// real window. The length is read from the PDF the program saves.
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

import { answerDialogs, op } from "./drive";
import { launchHost, passFirstStart } from "./launch";

type Printed = { html: string; title: string; widthMm: number };

const MM_PER_POINT = 25.4 / 72;

/** The pages of a PDF of the print engine, in whole millimetres: its page objects are plain text. */
const pagesOf = (path: string): [number, number][] =>
  [
    ...readFileSync(path, "latin1").matchAll(
      /\/MediaBox\s*\[\s*0 0 ([\d.]+) ([\d.]+)\s*\]/gu
    ),
  ].map(([, width, height]) => [
    Math.round(Number(width) * MM_PER_POINT),
    Math.round(Number(height) * MM_PER_POINT),
  ]);

test("sentinel: a receipt prints as long as its content, a sheet at its own size", async () => {
  test.setTimeout(3 * 60_000);
  const { app, page, folder } = await launchHost();
  await passFirstStart(page, { company: "Demir Klinik", isSample: false });
  const { id: client } = await op<{ id: string }>(page, "party.client:save", {
    name: "Zeynep Karadağ",
  });
  const { accountId } = await op<{ accountId: string }>(page, "party.open", {
    client,
  });
  const records: string[] = [];
  for (const amount of [40_000, 25_000, 10_000]) {
    const { id } = await op<{ id: string }>(page, "billing.collect", {
      account: accountId,
      amount,
      method: "cash",
      accept: ["over_debt"],
    });
    records.push(id);
  }
  const invoke = <T>(channel: string, input: unknown): Promise<T> =>
    page.evaluate(
      ([name, value]) =>
        (
          window as unknown as {
            desktop: {
              invoke: Record<string, (input: unknown) => Promise<unknown>>;
            };
          }
        ).desktop.invoke[name as string]?.(value),
      [channel, input] as const
    ) as Promise<T>;
  const render = async (
    ids: readonly string[],
    layout: string
  ): Promise<Printed> => {
    const { document } = await invoke<{ document: Printed }>("outputs:render", {
      items: ids.map((record) => ({ output: "receipt", record, layout })),
    });
    return document;
  };
  let count = 0;
  const saved = async (request: object): Promise<[number, number][]> => {
    count += 1;
    const path = join(folder, `kagit-${String(count)}.pdf`);
    await answerDialogs(app, { open: "", save: path });
    expect(
      await invoke("document:save-pdf", {
        fileName: "kagit",
        title: "Makbuz",
        ...request,
      })
    ).toMatchObject({ error: null });
    return pagesOf(path);
  };

  const [first = ""] = records;
  const roll = await render([first], "receipt-80");
  // The engine says no length for a roll; the theme's nominal 297 changes nothing.
  expect(roll).not.toHaveProperty("heightMm");
  const [short, ...rest] = await saved(roll);
  expect(rest).toEqual([]);
  expect(short?.[0]).toBe(80);
  expect(short?.[1]).toBeGreaterThan(40);
  expect(short?.[1]).toBeLessThan(200);
  expect(await saved({ ...roll, heightMm: 297 })).toEqual([short]);

  // Longer than 297 mm: one page, never cut in two.
  const long = {
    ...roll,
    html: roll.html.replace(
      "</body>",
      `${"<p>Uzayan fişin satırı</p>".repeat(120)}</body>`
    ),
    heightMm: 297,
  };
  const longPages = await saved(long);
  expect(longPages).toHaveLength(1);
  expect(longPages[0]?.[1]).toBeGreaterThan(297);

  // Merged: a page each, as long as one receipt, not as long as three.
  const merged = await saved(await render(records, "receipt-80"));
  expect(merged).toHaveLength(3);
  for (const [width, height] of merged) {
    expect(width).toBe(80);
    expect(Math.abs(height - (short?.[1] ?? 0))).toBeLessThanOrEqual(6);
  }

  // A sheet keeps its size, with or without a height.
  const { html } = await render([first], "A5-landscape");
  expect(await saved({ html, widthMm: 210, heightMm: 148 })).toEqual([
    [210, 148],
  ]);
  expect(await saved({ html: "<p>Sayfa</p>" })).toEqual([[210, 297]]);
  await app.close();
});
