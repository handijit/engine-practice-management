import {
  PatternState,
  useNavigation,
  WriteFormDialog,
} from "@handijitcom/app-kit/react";
import {
  DISPOSAL_METHODS,
  PRACTICE_RECORD_TYPES,
} from "@handijitcom/engine-practice-management";
import {
  Alert,
  Checkbox,
  ChipGroup,
  Field,
  FormGrid,
  FormGridItem,
  toast,
  TotalsList,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { useForgetTabs } from "../forgotten";
import { useEngine, useLoadOf, useSave } from "../kit";
import type { Named } from "../kit";
import type { Route } from "../routes";

type Method = (typeof DISPOSAL_METHODS)[number]["value"];
/** What destroying a record would do (`retention.dispose.plan`). */
type Plan = {
  readonly outcome: string;
  readonly method: Method;
  readonly holds: readonly {
    readonly code: string;
    readonly message: string;
  }[];
  readonly groups: readonly {
    readonly table: string;
    readonly action: string;
    readonly rows: number;
  }[];
};

const rowsOf = ({ groups }: Plan, isKept: boolean): number =>
  groups
    .filter(({ action }) => ["detach", "keep"].includes(action) === isKept)
    .reduce((sum, { rows }) => sum + rows, 0);

/**
 * Kişisel veriyi imha et: what goes and what holds it, then the destruction itself. It cannot be
 * taken back; its record names nobody.
 */
const DisposalDialog = ({
  client,
  contact,
  isAnimal,
  onClose,
}: {
  readonly client: Named;
  /** The person's card: a person is destroyed by it, an animal by its file. */
  readonly contact: string;
  readonly isAnimal: boolean;
  readonly onClose: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const navigation = useNavigation<Route>();
  const forget = useForgetTabs();
  const [method, setMethod] = useState<Method>("anonymize");
  const [isSure, setSure] = useState(false);
  const save = useSave();
  const target = {
    subject: isAnimal
      ? PRACTICE_RECORD_TYPES.client
      : PRACTICE_RECORD_TYPES.contact,
    id: isAnimal ? client.id : contact,
    method,
  };
  const load = useLoadOf(
    () =>
      call<Plan>("retention.dispose.plan", { ...target, reason: "request" }),
    `${client.id}|${method}`
  );
  const plan = load.data;
  const isReady = plan?.outcome === "ready";
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`Kişisel veriyi imha et · ${client.name}`}
      description="Kişinin silme isteği üzerine yapılır ve geri alınamaz. Belgeler ve küçük resimler de diskten silinir."
      submitLabel="İmha et"
      isSubmitting={save.isSaving}
      isSubmitDisabled={!isReady || !isSure}
      submitDisabledReason={
        isReady
          ? "Geri alınamayacağını onaylayın."
          : "Bu kayıt şimdi imha edilemez."
      }
      error={save.error}
      reads={[load]}
      onSubmit={async () => {
        let run = "";
        const isDone = await save.run(async () => {
          ({ run } = await call<{ run: string }>("retention.dispose", {
            items: [target],
            reason: "request",
          }));
        });
        if (!isDone) return;
        toast.success("İmha başladı; tutanağı burada izleyin.");
        navigation.replace({ view: "disposal", id: run });
        forget([client.name]);
      }}
      size="standard"
      testId="disposal-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <Field
            label="Yöntem"
            isRequired
            hint="Borç ya da ödeme kaydı olan kişi silinmez, anonimleştirilir: rakamlar adsız kalır."
          >
            {(props) => (
              <ChipGroup<Method>
                {...props}
                label="Yöntem"
                options={DISPOSAL_METHODS.map((option) => ({ ...option }))}
                value={method}
                onChange={(picked) => {
                  if (picked === null) return;
                  setMethod(picked);
                  // It was ticked for what the other would do.
                  setSure(false);
                }}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={12}>
          <PatternState
            isLoading={plan === null && load.error === null}
            skeletonRows={2}
          >
            {plan !== null &&
              (isReady ? (
                <TotalsList
                  items={[
                    {
                      term: "Silinecek ya da adsızlaşacak kayıt",
                      description: String(rowsOf(plan, false)),
                    },
                    {
                      term: "Yasa gereği adsız kalacak borç ve ödeme",
                      description: String(rowsOf(plan, true)),
                    },
                  ]}
                />
              ) : (
                <Alert tone="warning" title="Şimdi imha edilemez">
                  {plan.holds.map(({ message }) => message).join(" ") ||
                    "Kayıt daha önce imha edilmiş."}
                </Alert>
              ))}
          </PatternState>
        </FormGridItem>
        {isReady && (
          <FormGridItem span={12}>
            <Checkbox
              label="Geri alınamayacağını biliyorum"
              hint="Bu tarihten önce alınmış yedeklerde kopya durabilir; böyle bir yedek geri yüklenirse imha yinelenir."
              checked={isSure}
              onChange={(event) => setSure(event.target.checked)}
            />
          </FormGridItem>
        )}
      </FormGrid>
    </WriteFormDialog>
  );
};

export { DisposalDialog };
