import { todayIso } from "@handijitcom/app-kit";
import { useLoad } from "@handijitcom/app-kit/program-react";
import { WriteButton, WriteFormDialog } from "@handijitcom/app-kit/react";
import {
  blanksOf,
  CONSENT_CHANNELS,
} from "@handijitcom/engine-practice-management";
import {
  Alert,
  ChipGroup,
  DateField,
  Field,
  FormGrid,
  FormGridItem,
  Input,
  Select,
  Text,
  Textarea,
  toast,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { entityOf, useDocuments } from "../documents";
import { unfilled, useEngine, useSave } from "../kit";
import type { Named, Row } from "../kit";

type Channel = (typeof CONSENT_CHANNELS)[number]["value"];

/** A topic as `consent.state` answers it. */
type Topic = {
  readonly notice: string;
  readonly code: string;
  readonly kind: "consent" | "notice";
  readonly title: string;
  readonly isRequired: boolean;
  readonly isValid: boolean;
  readonly isCurrent: boolean;
  readonly latest: {
    readonly id: string;
    readonly decision: string;
    readonly decidedAt: string;
  } | null;
};
type Representative = {
  readonly relation: string;
  readonly name: string;
};
/** What the Rıza tab stands on (`consent.state`). */
type ConsentState = {
  readonly mustBeRepresented: boolean;
  readonly representatives: readonly Representative[];
  readonly topics: readonly Topic[];
};

const channelOptions = CONSENT_CHANNELS.map((option) => ({ ...option }));

/**
 * Who answers for a child or a person under guardianship; the person themselves otherwise. It is
 * a cell of the form's grid, so that no empty one is left when there is nobody to choose between.
 */
const GiverField = ({
  state: { mustBeRepresented, representatives },
  span,
  value,
  onChange,
  error,
}: {
  readonly span: 6 | 12;
  readonly state: ConsentState;
  readonly value: string;
  readonly onChange: (relation: string) => void;
  readonly error?: string | undefined;
}): ReactElement | null =>
  mustBeRepresented && representatives.length === 0 ? (
    <FormGridItem span={12}>
      <Alert tone="warning" title="Rıza verebilen yakın yok" variant="inline">
        Çocuk ya da kısıtlı adına veli ya da vasi cevap verir. Önce Özet
        sekmesinden yakınını ekleyip “Rıza verebilir” seçin.
      </Alert>
    </FormGridItem>
  ) : representatives.length === 0 ? null : (
    <FormGridItem span={span}>
      <Field
        label="Kim cevap verdi"
        isRequired={mustBeRepresented}
        error={error}
      >
        {({ id, ...aria }) => (
          <Select<string>
            {...aria}
            id={id}
            label="Kim cevap verdi"
            options={[
              ...(mustBeRepresented ? [] : [{ value: "", label: "Kendisi" }]),
              ...representatives.map(({ relation, name }) => ({
                value: relation,
                label: name,
              })),
            ]}
            value={value}
            onChange={onChange}
          />
        )}
      </Field>
    </FormGridItem>
  );

/** The first who may answer: nobody else when they must be represented. */
const firstGiver = ({
  mustBeRepresented,
  representatives,
}: ConsentState): string =>
  mustBeRepresented ? (representatives[0]?.relation ?? "") : "";

/** Bir karar: told, given or refused; how, by whom, and the scan of a signed paper. */
const ConsentDialog = ({
  client,
  topic,
  state,
  onClose,
  onSaved,
}: {
  readonly client: Named;
  readonly topic: Topic;
  readonly state: ConsentState;
  readonly onClose: () => void;
  readonly onSaved: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const { api } = useDocuments();
  const [decision, setDecision] = useState<"given" | "refused" | null>(null);
  const [channel, setChannel] = useState<Channel>("signature");
  const [givenBy, setGivenBy] = useState(firstGiver(state));
  const [givenOn, setGivenOn] = useState(todayIso());
  const [scan, setScan] = useState<{ id: string; title: string } | null>(null);
  const [note, setNote] = useState("");
  const save = useSave([
    "decision",
    "given_by",
    "document",
    "given_on",
    "given_channel",
  ]);
  const isNotice = topic.kind === "notice";
  const add = async (): Promise<void> => {
    await save.run(async () => {
      const [outcome] = await api.pick({
        entity: entityOf(client.id),
        purpose: "scan",
        category: topic.title,
      });
      if (outcome === undefined) return;
      if (outcome.status === "rejected") {
        toast.error(outcome.message);
        return;
      }
      setScan({ id: outcome.document.id, title: outcome.document.title });
    });
  };
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`${topic.title} · ${client.name}`}
      description={
        isNotice
          ? "Aydınlatma bir bilgilendirmedir; rıza yerine geçmez."
          : "Kayıt sonradan değişmez ve silinmez; rıza geri çekilirse yeni bir kayıt eklenir."
      }
      submitLabel={isNotice ? "Bilgilendirildi olarak kaydet" : "Kararı kaydet"}
      isSubmitting={save.isSaving}
      isDirty={scan !== null || note !== ""}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(() =>
          call("consent.record:save", {
            client: client.id,
            notice: topic.notice,
            decision: isNotice ? null : decision,
            given_channel: channel,
            given_by: givenBy === "" ? null : givenBy,
            given_on: givenOn,
            document: scan?.id ?? null,
            note: note === "" ? null : note,
          })
        );
        if (isDone) onSaved();
      }}
      size="standard"
      testId="consent-dialog"
    >
      <FormGrid>
        {!isNotice && (
          <FormGridItem span={12}>
            <Field label="Karar" isRequired error={save.fieldError("decision")}>
              {(props) => (
                <ChipGroup<"given" | "refused">
                  {...props}
                  label="Karar"
                  options={[
                    { value: "given", label: "Rıza verdi" },
                    { value: "refused", label: "Rıza vermedi" },
                  ]}
                  value={decision}
                  onChange={(picked) => {
                    if (picked !== null) setDecision(picked);
                  }}
                />
              )}
            </Field>
          </FormGridItem>
        )}
        <FormGridItem span={12}>
          <Field
            label="Nasıl"
            isRequired
            error={save.fieldError("given_channel")}
          >
            {(props) => (
              <ChipGroup<Channel>
                {...props}
                label="Nasıl"
                options={channelOptions}
                value={channel}
                onChange={(picked) => {
                  if (picked !== null) setChannel(picked);
                }}
              />
            )}
          </Field>
        </FormGridItem>
        {channel === "paper" && (
          <FormGridItem span={12}>
            <Field
              label="Taranmış kâğıt"
              isRequired
              hint="Dosyanın belgelerine eklenir."
              error={save.fieldError("document")}
            >
              {(props) => (
                <span>
                  <WriteButton
                    {...props}
                    type="button"
                    variant={UIVariant.SECONDARY}
                    onClick={() => void add()}
                  >
                    {scan === null ? "Dosya seç" : "Başka dosya seç"}
                  </WriteButton>{" "}
                  {scan?.title}
                </span>
              )}
            </Field>
          </FormGridItem>
        )}
        <GiverField
          span={6}
          state={state}
          value={givenBy}
          onChange={setGivenBy}
          error={save.fieldError("given_by")}
        />
        <FormGridItem span={6}>
          <Field label="Tarih" isRequired error={save.fieldError("given_on")}>
            {(props) => (
              <DateField
                {...props}
                max={todayIso()}
                value={givenOn}
                onChange={(event) => setGivenOn(event.target.value)}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={12}>
          <Field label="Açıklama">
            {(props) => (
              <Textarea
                {...props}
                rows={2}
                maxLength={500}
                value={note}
                onChange={(event) => setNote(event.target.value)}
              />
            )}
          </Field>
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

/** Rızayı geri çek: the consent before it stays in the records; nothing is written over it. */
const WithdrawDialog = ({
  client,
  topic,
  state,
  onClose,
  onSaved,
}: {
  readonly client: Named;
  readonly topic: Topic;
  readonly state: ConsentState;
  readonly onClose: () => void;
  readonly onSaved: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const [channel, setChannel] = useState<Channel>("signature");
  const [givenBy, setGivenBy] = useState(firstGiver(state));
  const [note, setNote] = useState("");
  const save = useSave(["givenBy"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`Rızayı geri çek · ${topic.title}`}
      description="Geri çekme bugünden sonrası için geçerlidir; önceki kayıt durur. Bu rızaya dayanan işi durdurun."
      submitLabel="Geri çek"
      isSubmitting={save.isSaving}
      isDirty={note !== ""}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(() =>
          call("consent.withdraw", {
            client: client.id,
            notice: topic.notice,
            channel,
            givenBy: givenBy === "" ? null : givenBy,
            note: note === "" ? null : note,
          })
        );
        if (!isDone) return;
        toast.success("Rıza geri çekildi.");
        onSaved();
      }}
      size="compact"
      testId="withdraw-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <Field label="Nasıl bildirdi" isRequired>
            {(props) => (
              <ChipGroup<Channel>
                {...props}
                label="Nasıl bildirdi"
                options={channelOptions}
                value={channel}
                onChange={(picked) => {
                  if (picked !== null) setChannel(picked);
                }}
              />
            )}
          </Field>
        </FormGridItem>
        <GiverField
          span={12}
          state={state}
          value={givenBy}
          onChange={setGivenBy}
          error={save.fieldError("givenBy")}
        />
        <FormGridItem span={12}>
          <Field label="Açıklama">
            {(props) => (
              <Textarea
                {...props}
                rows={2}
                maxLength={500}
                value={note}
                onChange={(event) => setNote(event.target.value)}
              />
            )}
          </Field>
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

/** Metni yazdır: the text's own blanks are filled first; one left empty is not printed. */
const PrintTextDialog = ({
  client,
  topic,
  state,
  onClose,
}: {
  readonly client: Named;
  readonly topic: Topic;
  readonly state: ConsentState;
  readonly onClose: () => void;
}): ReactElement => {
  const { call, print } = useEngine();
  const [givenBy, setGivenBy] = useState(firstGiver(state));
  const [blanks, setBlanks] = useState<Readonly<Record<string, string>>>({});
  const text = useLoad(
    () => call<Row>("consent.notice:get", topic.notice),
    [topic.notice]
  );
  const marks = blanksOf(String(text.data?.["text"] ?? ""));
  const save = useSave(marks);
  return (
    <WriteFormDialog
      isOpen
      isWrite={false}
      onClose={onClose}
      title={`${topic.title} · ${client.name}`}
      submitLabel="Yazdır"
      isSubmitDisabled={text.data === null}
      submitDisabledReason="Metin açılıyor."
      error={save.error}
      onSubmit={async () => {
        const isFilled = await save.run(
          () => Promise.resolve(),
          marks.flatMap((mark) => unfilled(mark, blanks[mark] ?? ""))
        );
        if (!isFilled) return;
        void print({
          output: topic.kind,
          record: client.id,
          params: {
            notice: topic.notice,
            givenBy: givenBy === "" ? null : givenBy,
            blanks,
          },
        });
        onClose();
      }}
      size="standard"
      testId="print-text-dialog"
    >
      <FormGrid>
        <FormGridItem span={12}>
          <Text>
            İmzalanan kâğıdı tarayıp “Islak imzalı kâğıt” olarak kaydedin.
          </Text>
        </FormGridItem>
        <GiverField
          span={12}
          state={state}
          value={givenBy}
          onChange={setGivenBy}
        />
        {marks.map((mark) => (
          <FormGridItem key={mark} span={6}>
            <Field
              label={`${mark.charAt(0).toLocaleUpperCase("tr-TR")}${mark.slice(1)}`}
              error={save.fieldError(mark)}
              isRequired
            >
              {(props) => (
                <Input
                  {...props}
                  value={blanks[mark] ?? ""}
                  onChange={(event) =>
                    setBlanks((now) => ({ ...now, [mark]: event.target.value }))
                  }
                />
              )}
            </Field>
          </FormGridItem>
        ))}
      </FormGrid>
    </WriteFormDialog>
  );
};

export type { ConsentState, Topic };
export {
  ConsentDialog,
  firstGiver,
  GiverField,
  PrintTextDialog,
  WithdrawDialog,
};
