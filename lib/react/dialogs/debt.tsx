import { formatDay } from "@handijitcom/app-kit";
import { useLoad } from "@handijitcom/app-kit/program-react";
import { ChargeDialog, useAcceptQuestion } from "@handijitcom/app-kit/react";
import type { AcceptedAnswers, Charge } from "@handijitcom/app-kit/react";
import { formatMoney, toast } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { DetailDrawer, Facts } from "../drawer";
import { act, useEngine } from "../kit";

/** What was written of a debt before an act: written once more, the act is taken back. */
type Said = Charge & { readonly charge: string };
/** `party.charge.open`. */
type ManualDebt = Said & {
  readonly open: number;
  readonly isCancelled: boolean;
};

/** The message of each debt's last change: only the last one is taken back. */
const notices = new Map<string, number>();
/** Says what was done with a debt and offers to take it back; the message before it closes. */
const say = (
  charge: string,
  text: string,
  back?: () => Promise<void>
): void => {
  const earlier = notices.get(charge);
  if (earlier !== undefined) toast.dismiss(earlier);
  notices.delete(charge);
  if (back === undefined) toast.success(text);
  else
    notices.set(
      charge,
      toast.success(text, {
        action: { label: "Geri al", onClick: () => void act(back) },
      })
    );
};

/** Borç yaz: a debt that comes from no work and no invoice, on an account. */
const DebtDialog = ({
  account,
  name,
  onClose,
  onDone,
}: {
  readonly account: string;
  /** Whose account it is. */
  readonly name: string;
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { call } = useEngine();
  return (
    <ChargeDialog
      party={name}
      onClose={onClose}
      onSave={async (said) => {
        const { id } = await call<{ id: string }>("party.charge", {
          account,
          ...said,
        });
        say(id, "Borç yazıldı.", async () => {
          await call("party.charge.reverse", { charge: id, left: said });
          say(id, "Borç silindi.");
          onDone();
        });
        onDone();
      }}
      testId="debt-dialog"
    />
  );
};

/** A debt written by hand, opened from the statement: corrected or deleted, either taken back. */
const DebtDrawer = ({
  id,
  name,
  onClose,
  onChanged,
}: {
  readonly id: string;
  readonly name: string;
  readonly onClose: () => void;
  readonly onChanged: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const accept = useAcceptQuestion();
  const [isCorrected, setCorrected] = useState(false);
  const load = useLoad(
    () => call<ManualDebt>("party.charge.open", { charge: id }),
    [id]
  );
  const debt = load.data;
  const done = (): void => {
    setCorrected(false);
    load.reload();
    onChanged();
  };
  /** Writes it, asking what is to be asked; what it was before is one press away. */
  const write = async (
    text: string,
    /** What this leaves of it: changed since, it is not taken back. */
    left: Charge | null,
    run: (yes: AcceptedAnswers) => Promise<Said>
  ): Promise<boolean> => {
    const before = await accept(run);
    if (before === null) return false;
    say(id, text, async () => {
      const back = await accept((yes) =>
        call("party.charge.change", { ...before, left, ...yes })
      );
      if (back === null) return;
      say(id, "Geri alındı.");
      onChanged();
    });
    return true;
  };
  if (isCorrected && debt !== null)
    return (
      <ChargeDialog
        party={name}
        value={debt}
        onClose={() => setCorrected(false)}
        onSave={async (said) => {
          const isDone = await write("Borç düzeltildi.", said, (yes) =>
            call("party.charge.change", { charge: id, ...said, ...yes })
          );
          if (isDone) done();
        }}
        testId="debt-dialog"
      />
    );
  return (
    <DetailDrawer
      title="Borç"
      load={load}
      onClose={onClose}
      acts={
        debt === null || debt.isCancelled
          ? []
          : [
              { label: "Düzelt", onClick: () => setCorrected(true) },
              {
                label: "Sil",
                isDanger: true,
                onClick: () =>
                  act(async () => {
                    const isDone = await write("Borç silindi.", null, (yes) =>
                      call("party.charge.reverse", { charge: id, ...yes })
                    );
                    if (!isDone) return;
                    onClose();
                    onChanged();
                  }),
              },
            ]
      }
      testId="debt-drawer"
    >
      {(row) => (
        <Facts
          facts={[
            { label: "Kimin", value: name },
            { label: "Tarih", value: formatDay(row.date) },
            { label: "Tutar", value: formatMoney(row.amount) },
            {
              label: "Kalan",
              value: row.isCancelled
                ? "Silindi"
                : row.open === 0
                  ? "Ödendi"
                  : formatMoney(row.open),
            },
            row.description === ""
              ? null
              : { label: "Açıklama", value: row.description, isWide: true },
          ]}
        />
      )}
    </DetailDrawer>
  );
};

export { DebtDialog, DebtDrawer };
