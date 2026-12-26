import { useLoad } from "@handijitcom/app-kit/program-react";
import {
  PROCEDURE_TOPICS,
  RISKS,
} from "@handijitcom/engine-practice-management";
import {
  Alert,
  Field,
  FormGrid,
  FormGridItem,
  Input,
  Textarea,
} from "@handijitcom/ui";
import {
  NewRecordPage,
  PatternState,
  useNavigation,
} from "@handijitcom/app-kit/react";
import type { ReactElement } from "react";
import { useState } from "react";

import { firstGiver, GiverField } from "../dialogs/consent";
import type { ConsentState } from "../dialogs/consent";
import { RecordChoice, useEngine } from "../kit";
import type { Named, Row } from "../kit";
import type { Route } from "../routes";

/**
 * İşlem için bilgilendirme ve rıza formu: the service's own words, completed for this person.
 * The program gives no medical text; without the risks the doctor wrote nothing is printed. One
 * screen: the texts open under the service once it is chosen, and are of that service alone.
 */
const ProcedurePage = ({ id }: { readonly id: string }): ReactElement => {
  const { call, lower, print, profile, term } = useEngine();
  const navigation = useNavigation<Route>();
  const isAnimal = profile.clients === "animals";
  const client = useLoad(
    () => call<Row & Named>("party.dossier:get", id),
    [id]
  );
  const leave = (): void =>
    navigation.replace({ view: "client", id, tab: "consents" });
  const [service, setService] = useState<Named | null>(null);
  const [informedBy, setInformedBy] = useState<Named | null>(null);
  const [performedBy, setPerformedBy] = useState<Named | null>(null);
  const [topics, setTopics] = useState<Readonly<Record<string, string>>>({});
  const [other, setOther] = useState({
    interpreter: "",
    estimate: "",
  });
  const [giver, setGiver] = useState<string | null>(null);
  const state = useLoad(
    () => call<ConsentState>("consent.state", { client: id }),
    [id]
  );
  const card = useLoad(
    () =>
      service === null
        ? Promise.resolve(null)
        : call<Row>("services.service:get", service.id),
    [service?.id]
  );
  // The last service's card stays until the next one is read; its words are not this one's.
  const texts = card.data?.id === service?.id ? card.data : null;
  const textOf = (field: string): string =>
    topics[field] ?? String(texts?.[field] ?? "");
  const givenBy = giver ?? (state.data === null ? "" : firstGiver(state.data));
  const hasNoSigner = state.data?.mustBeRepresented === true && givenBy === "";
  const text = (key: keyof typeof other, label: string, hint?: string) => (
    <FormGridItem key={key} span={6}>
      <Field
        label={label}
        isRequired={key === "estimate"}
        {...(hint === undefined ? {} : { hint })}
      >
        {(props) => (
          <Input
            {...props}
            value={other[key]}
            onChange={(event) =>
              setOther((now) => ({ ...now, [key]: event.target.value }))
            }
          />
        )}
      </Field>
    </FormGridItem>
  );
  const choose = (picked: Named | null): void => {
    setService(picked);
    // What was written and priced for the one before is not said of this one.
    setTopics({});
    setOther((now) => ({ ...now, estimate: "" }));
  };
  const validate = (): string | null => {
    if (service === null) return `${term("service")} seçin.`;
    if (hasNoSigner) return "Rıza verebilen yakınını seçin.";
    if (isAnimal && other.estimate.trim() === "")
      return "Tahmini bedeli yazın.";
    if (texts === null)
      return "Bilgilendirme metinleri açılmadı; açılınca yeniden basın.";
    return textOf(RISKS).trim() === ""
      ? "Olası istenmeyen sonuçları hekim yazmadan form basılmaz."
      : null;
  };
  return (
    <NewRecordPage
      title={`Bilgilendirme ve rıza formu · ${client.data?.name ?? ""}`}
      isWrite={false}
      isDirty={service !== null}
      isLoading={client.data === null}
      error={client.error}
      onRetry={client.reload}
      saveLabel="Yazdır"
      onCancel={leave}
      testId="procedure"
      validate={validate}
      onSave={async () => {
        await print({
          output: "procedure-consent",
          record: id,
          params: {
            service: service?.id,
            informedBy: informedBy?.id ?? null,
            performedBy: performedBy?.id ?? null,
            givenBy: givenBy === "" ? null : givenBy,
            ...other,
            topics,
          },
        });
      }}
    >
      <FormGrid>
        <FormGridItem span={12}>
          <RecordChoice
            channel="services.service"
            label={term("service")}
            value={service}
            onChange={choose}
            isRequired
          />
        </FormGridItem>
        <FormGridItem span={6}>
          <RecordChoice
            channel="staff.employee"
            label="Bilgilendiren"
            value={informedBy}
            onChange={setInformedBy}
            filters={{ active: true }}
          />
        </FormGridItem>
        <FormGridItem span={6}>
          <RecordChoice
            channel="staff.employee"
            label="İşlemi yapan"
            value={performedBy}
            onChange={setPerformedBy}
            filters={{ active: true }}
          />
        </FormGridItem>
        {state.data !== null && (
          <GiverField
            span={6}
            state={state.data}
            value={givenBy}
            onChange={setGiver}
          />
        )}
        {isAnimal
          ? text("estimate", "Tahmini bedel")
          : text("interpreter", "Tercüman", "Varsa adı.")}
      </FormGrid>
      {service !== null && (
        <PatternState
          isLoading={texts === null}
          error={texts === null ? card.error : null}
          onRetry={card.reload}
          skeletonRows={3}
        >
          <FormGrid>
            <FormGridItem span={12}>
              <Alert tone="info" variant="inline">
                Metinler {lower("service")} sayfasından gelir; bu kişiye göre
                tamamlayın. Yazdıklarınız yalnız kâğıda geçer.
              </Alert>
            </FormGridItem>
            {textOf(RISKS).trim() === "" && (
              <FormGridItem span={12}>
                <Alert tone="warning" variant="inline">
                  Olası istenmeyen sonuçlar boş. Bu bölümü hekim yazar; program
                  hazır tıbbi metin vermez.
                </Alert>
              </FormGridItem>
            )}
            {PROCEDURE_TOPICS.map(({ field, label }) => (
              <FormGridItem key={field} span={6}>
                <Field label={label} isRequired={field === RISKS}>
                  {(props) => (
                    <Textarea
                      {...props}
                      rows={3}
                      maxLength={3000}
                      value={textOf(field)}
                      onChange={(event) =>
                        setTopics((now) => ({
                          ...now,
                          [field]: event.target.value,
                        }))
                      }
                    />
                  )}
                </Field>
              </FormGridItem>
            ))}
          </FormGrid>
        </PatternState>
      )}
    </NewRecordPage>
  );
};

export { ProcedurePage };
