import { WriteFormDialog } from "@handijitcom/app-kit/react";
import {
  Button,
  ChipGroup,
  DataTable,
  Field,
  FormGrid,
  FormGridItem,
  Modal,
  Textarea,
  toast,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { closed } from "../cells";
import { unfilled, useEngine, useSave } from "../kit";
import { whenText } from "../visit";
import type { Visit } from "../visit";
import type { BookingAsk } from "./booking";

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
  const [reason, setReason] = useState("");
  const [answer, setAnswer] = useState<Cancelled | null>(null);
  const save = useSave(["reason"]);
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
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title="Randevuyu iptal et"
      submitLabel="Randevuyu iptal et"
      isSubmitting={save.isSaving}
      isDirty={reason !== ""}
      error={save.error}
      onSubmit={async () => {
        let given: Cancelled | null = null;
        const isDone = await save.run(
          async () => {
            given = await call<Cancelled>("calendar.cancel", {
              appointment: visit.id,
              reason,
              by,
            });
          },
          unfilled("reason", reason, "Nedenini yazın.")
        );
        if (!isDone || given === null) return;
        const { makeup, waiting, cancelClass }: Cancelled = given;
        onDone();
        toast.success(
          cancelClass === "late"
            ? "Randevu iptal edildi; geç iptal olarak yazıldı."
            : "Randevu iptal edildi."
        );
        if (waiting.length > 0 || (makeup.length > 0 && visit.group === null))
          setAnswer(given);
        else onClose();
      }}
      size="compact"
      testId="visit-cancel-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <Field label="Kim iptal etti">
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
        <FormGridItem span={12}>
          <Field label="Neden" isRequired error={save.fieldError("reason")}>
            {(props) => (
              <Textarea
                {...props}
                rows={2}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
            )}
          </Field>
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

export { VisitCancelDialog };
