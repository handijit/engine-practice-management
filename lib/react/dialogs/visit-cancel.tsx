import {
  Button,
  Checkbox,
  ChipGroup,
  DataTable,
  Field,
  FormGridItem,
  Modal,
  toast,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { closed } from "../cells";
import { useEngine } from "../kit";
import { whenText } from "../visit";
import type { Visit } from "../visit";
import type { BookingAsk } from "./booking";
import { CancelDialog } from "./cancel";

type Waiting = {
  readonly id: string;
  readonly client: string;
  readonly name: string;
  readonly note: string;
};
type Cancelled = {
  readonly cancelClass: "late" | "on_time" | null;
  readonly makeup: readonly { readonly startsAt: string }[];
  readonly waiting: readonly Waiting[];
};

/** İptal et: who gave it up decides whether it was late; then who may take the hour. */
const VisitCancelDialog = ({
  visit,
  onClose,
  onDone,
  onBook,
}: {
  readonly visit: Visit;
  readonly onClose: () => void;
  /** The appointment is cancelled; the list behind is read again. */
  readonly onDone: () => void;
  readonly onBook: (ask: BookingAsk) => void;
}): ReactElement => {
  const { call, lower } = useEngine();
  const [by, setBy] = useState<"client" | "practice">("client");
  const [isRest, setRest] = useState(false);
  const [answer, setAnswer] = useState<Cancelled | null>(null);
  const service = { id: visit.service, name: visit.serviceName };
  const staff = visit.holds.find((held) => held.staff !== null)?.staff ?? null;
  if (answer !== null)
    return (
      <Modal
        isOpen
        onClose={onClose}
        title="Randevu iptal edildi"
        testId="visit-cancelled"
        footer={
          <Button type="button" variant={UIVariant.SECONDARY} onClick={onClose}>
            Kapat
          </Button>
        }
      >
        <div className="hd-practice-stack">
          {answer.makeup.length > 0 && visit.group === null && (
            <Field label="Yerine başka bir saat verin">
              {({ id }) => (
                <ChipGroup<string>
                  id={id}
                  label="Yerine başka bir saat verin"
                  options={answer.makeup.map(({ startsAt }) => ({
                    value: startsAt,
                    label: whenText(startsAt),
                  }))}
                  value={null}
                  onChange={(startsAt) => {
                    if (startsAt !== null)
                      onBook({
                        client: { id: visit.client ?? "", name: visit.who },
                        service,
                        staff,
                        startsAt,
                        ...(visit.planItem === null
                          ? {}
                          : { planItem: visit.planItem }),
                      });
                  }}
                />
              )}
            </Field>
          )}
          {answer.waiting.length > 0 && (
            <DataTable<Waiting>
              label={`${whenText(visit.startsAt)} için bekleyenler`}
              rows={[...answer.waiting]}
              getRowKey={(row) => row.id}
              columns={closed("page", [
                {
                  key: "name",
                  label: "Ad",
                  isAlwaysVisible: true,
                  render: (row) => row.name,
                },
                {
                  key: "note",
                  label: "Not",
                  render: (row) => row.note || "–",
                },
                {
                  key: "actions",
                  srLabel: "İşlemler",
                  isAlwaysVisible: true,
                  render: (row) => (
                    <Button
                      type="button"
                      variant={UIVariant.SECONDARY}
                      size={UISize.XSMALL}
                      onClick={() =>
                        onBook({
                          client: { id: row.client, name: row.name },
                          service,
                          staff,
                          startsAt: visit.startsAt,
                          waitlist: row.id,
                        })
                      }
                    >
                      Randevu ver
                    </Button>
                  ),
                },
              ])}
            />
          )}
        </div>
      </Modal>
    );
  return (
    <CancelDialog
      title="Randevuyu iptal et"
      submitLabel="Randevuyu iptal et"
      onClose={onClose}
      onCancel={async (said) => {
        const given = await call<Cancelled>("calendar.cancel", {
          appointment: visit.id,
          by,
          isRest,
          ...said,
        });
        const { makeup, waiting, cancelClass } = given;
        onDone();
        toast.success(
          cancelClass === "late"
            ? "Randevu iptal edildi; geç iptal olarak yazıldı."
            : isRest
              ? `${String(visit.after + 1)} randevu iptal edildi.`
              : "Randevu iptal edildi."
        );
        if (waiting.length > 0 || (makeup.length > 0 && visit.group === null))
          setAnswer(given);
        else onClose();
      }}
      testId="visit-cancel-dialog"
    >
      <FormGridItem span={12}>
        <Field
          label="Kim iptal etti"
          hint={
            by === "practice"
              ? "Yanlış yazılan randevu da böyle iptal edilir; geç iptal sayılmaz."
              : undefined
          }
        >
          {({ id }) => (
            <ChipGroup<"client" | "practice">
              id={id}
              label="Kim iptal etti"
              options={[
                { value: "client", label: `Kendisi (${lower("client")})` },
                { value: "practice", label: "Biz" },
              ]}
              value={by}
              onChange={(next) => {
                if (next !== null) setBy(next);
              }}
            />
          )}
        </Field>
      </FormGridItem>
      {visit.after > 0 && (
        <FormGridItem span={12}>
          <Checkbox
            label={`Sonraki ${String(visit.after)} randevusu da iptal edilsin`}
            hint={`Bundan sonraki bütün “${visit.serviceName}” randevuları.`}
            checked={isRest}
            onChange={(event) => setRest(event.target.checked)}
          />
        </FormGridItem>
      )}
    </CancelDialog>
  );
};

export { VisitCancelDialog };
