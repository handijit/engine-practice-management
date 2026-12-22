import { useLoad } from "@handijitcom/app-kit/program-react";
import {
  DuplicateNotice,
  useNavigation,
  useOnScreen,
  Wizard,
} from "@handijitcom/app-kit/react";
import {
  CONSENT_CHANNELS,
  NOTICE_CODE,
} from "@handijitcom/engine-practice-management";
import {
  Alert,
  Checkbox,
  ChipGroup,
  Field,
  formatPhone,
  FormGrid,
  FormGridItem,
  toast,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useRef, useState } from "react";

import { useFields } from "../fields";
import { RecordChoice, useEngine } from "../kit";
import type { Named, Page, Row } from "../kit";
import type { Route } from "../routes";

const PERSON = [
  "name",
  "tax_number",
  "birth_date",
  "sex",
  "file_no",
  "client_status",
  "opening_balance",
  "alert_note",
] as const;
const CONTACT = [
  "phone",
  "email",
  "address",
  "district",
  "city",
  "source_channel",
  "primary_staff",
] as const;
const RELATIVE = [
  "name",
  "phone",
  "relation_kind",
  "can_be_informed",
  "can_consent",
  "is_payer",
] as const;
const POLICY = ["policy_no", "valid_from", "valid_to"] as const;
const ANIMAL = [
  "name",
  "species",
  "breed",
  "birth_date",
  "sex",
  "neutered",
  "color",
  "microchip",
  "passport_no",
  "file_no",
  "client_status",
  "primary_staff",
  "alert_note",
] as const;
const OWNER = [
  "name",
  "phone",
  "email",
  "address",
  "district",
  "city",
  "opening_balance",
] as const;

type Candidate = {
  readonly id: string;
  readonly name: string;
  readonly phone: string | null;
  readonly file_no: string;
};
type NoticeRow = Row & {
  readonly code: string;
  readonly title: string;
  readonly text: string;
};
type Told = "paper" | "signature" | "verbal";

/**
 * Whether the person was told what is kept about them, kept with the file itself. A practice that
 * has not published its text yet is sent to do it; nothing is written in its place.
 */
const useTold = () => {
  const { call } = useEngine();
  const [isTold, setTold] = useState(false);
  const [channel, setChannel] = useState<Told>("signature");
  const load = useLoad(
    async () =>
      (
        await call<Page<NoticeRow>>("consent.notice:list", {
          filters: { kind: ["notice"] },
          limit: 50,
        })
      ).rows.find(({ code }) => code === NOTICE_CODE) ?? null,
    []
  );
  const notice = load.data;
  return {
    isDirty: isTold,
    /** Writes the record; `givenBy` is the relative who listened for a child. */
    save: async (client: string, givenBy: string | null): Promise<void> => {
      if (!isTold || notice === null) return;
      await call("consent.record:save", {
        client,
        notice: notice.id,
        given_channel: channel,
        given_by: givenBy,
      });
    },
    content: (
      <FormGrid>
        <FormGridItem span={12}>
          {load.isLoading ? null : notice === null ? (
            <Alert tone="warning" title="Aydınlatma metniniz yayınlanmamış">
              KVKK › Metinler sekmesinde hazır metni tamamlayıp yayınlayın.
              Kaydı şimdi bitirebilir, bilgilendirmeyi sonra dosyanın Rıza
              sekmesinden yazabilirsiniz.
            </Alert>
          ) : (
            <Checkbox
              label="Aydınlatma metni verildi"
              hint="Metni dosyanın Rıza sekmesinden yazdırırsınız. Aydınlatma bir onay değildir; açık rıza ayrıca alınır."
              checked={isTold}
              onChange={(event) => setTold(event.target.checked)}
            />
          )}
        </FormGridItem>
        {isTold && (
          <FormGridItem span={12}>
            <Field label="Nasıl bilgilendirildi" isRequired>
              {(props) => (
                <ChipGroup<Told>
                  {...props}
                  label="Nasıl bilgilendirildi"
                  // The scan of a signed paper needs the file first; it is added on its page.
                  options={CONSENT_CHANNELS.filter(
                    ({ value }) => value !== "paper"
                  ).map((option) => ({ ...option }))}
                  value={channel}
                  onChange={(picked) => {
                    if (picked !== null) setChannel(picked);
                  }}
                />
              )}
            </Field>
          </FormGridItem>
        )}
      </FormGrid>
    ),
  };
};

/** What a finish cut short already wrote: the next try goes on from there. */
type Written = { client?: string; owner?: string; relation?: string | null };

/** Yeni danışan: who they are, how to reach them and whom, who pays, what they were told. */
const NewPerson = (): ReactElement => {
  const { call, lower, term } = useEngine();
  const navigation = useNavigation<Route>();
  const isOnScreen = useOnScreen();
  const person = useFields("client");
  const relative = useFields("relation");
  const policy = useFields("coverage");
  const [institution, setInstitution] = useState<Named | null>(null);
  const [missing, setMissing] = useState(false);
  const told = useTold();
  const written = useRef<Written & { policy?: boolean }>({});
  const name = String(person.values["name"] ?? "");
  const phone = String(person.values["phone"] ?? "");
  const taxNumber = String(person.values["tax_number"] ?? "");
  const same = useLoad(
    () =>
      name.trim().length < 3 && phone === "" && taxNumber === ""
        ? Promise.resolve([])
        : call<readonly Candidate[]>("party.duplicates.find", {
            name,
            ...(phone === "" ? {} : { phone }),
            ...(taxNumber === "" ? {} : { taxNumber }),
          }),
    [name, phone, taxNumber]
  );
  const notice = (
    <DuplicateNotice
      title="Aynı kişi olabilecek dosyalar"
      candidates={(same.data ?? []).map((row) => ({
        id: row.id,
        label: row.name,
        detail:
          row.phone === null
            ? row.file_no
            : `${row.file_no} · ${formatPhone(row.phone)}`,
      }))}
      onOpen={(id) => navigation.navigate({ view: "client", id })}
    />
  );
  const hasRelative = relative.isDirty;
  const leave = (): void => navigation.navigate({ view: "clients" });
  return (
    <Wizard
      title={`Yeni ${lower("client")}`}
      isDirty={
        person.isDirty ||
        relative.isDirty ||
        institution !== null ||
        told.isDirty
      }
      onCancel={leave}
      finishLabel="Dosyayı aç"
      testId="new-client"
      steps={[
        {
          id: "person",
          label: "Kimlik",
          render: () => (
            <>
              {notice}
              {person.draw(PERSON)}
            </>
          ),
          validate: () => person.check(PERSON),
        },
        {
          id: "contact",
          label: "İletişim ve yakın",
          description: `${term("relation")} boş kalabilir; çocuk ya da kısıtlı için rıza verebilen bir yakın gerekir.`,
          render: () => (
            <>
              {notice}
              {person.draw(CONTACT)}
              <FormGrid>
                <FormGridItem span={12}>
                  <strong>{term("relation")}</strong>
                </FormGridItem>
              </FormGrid>
              {relative.draw(RELATIVE)}
            </>
          ),
          validate: () =>
            person.check(CONTACT) ??
            (hasRelative ? relative.check(RELATIVE) : null),
        },
        {
          id: "institution",
          label: term("institution"),
          description: "Ücretin bir payını sigorta ya da kurum ödüyorsa.",
          isOptional: true,
          render: () => (
            <>
              <RecordChoice
                channel="party.institution"
                label={term("institution")}
                value={institution}
                onChange={(picked) => {
                  setInstitution(picked);
                  setMissing(false);
                }}
                placeholder="Kurum adı"
                error={missing ? "Poliçe için kurumu seçin." : undefined}
                hint="Listede yoksa önce Kurumlar sayfasından ekleyin."
              />
              {policy.draw(POLICY)}
            </>
          ),
          validate: () => {
            if (institution !== null || !policy.isDirty)
              return policy.check(POLICY);
            setMissing(true);
            return "Poliçe için kurumu seçin.";
          },
        },
        {
          id: "notice",
          label: "Aydınlatma",
          render: () => told.content,
        },
      ]}
      onFinish={async () => {
        const done = written.current;
        done.client ??= (
          await call<Row>("party.client:save", person.toSave())
        ).id;
        const { client } = done;
        if (done.relation === undefined)
          done.relation = hasRelative
            ? (
                await call<Row>("party.relation:save", {
                  ...relative.toSave(),
                  client,
                })
              ).id
            : null;
        if (institution !== null && done.policy !== true) {
          await call("party.coverage:save", {
            ...policy.toSave(),
            client,
            institution: institution.id,
          });
          done.policy = true;
        }
        await told.save(
          client,
          relative.values["can_consent"] === true ? done.relation : null
        );
        toast.success(`${name} kaydedildi.`);
        if (isOnScreen()) navigation.replace({ view: "client", id: client });
      }}
    />
  );
};

/** Yeni hayvan: its owner, found or new, the animal, and what the owner was told. */
const NewAnimal = (): ReactElement => {
  const { call, lower, term } = useEngine();
  const navigation = useNavigation<Route>();
  const isOnScreen = useOnScreen();
  const [known, setKnown] = useState<Named | null>(null);
  const owner = useFields("owner");
  const animal = useFields("animal");
  const told = useTold();
  const written = useRef<Written>({});
  return (
    <Wizard
      title={`Yeni ${lower("animal")}`}
      isDirty={
        known !== null || owner.isDirty || animal.isDirty || told.isDirty
      }
      onCancel={() => navigation.navigate({ view: "clients" })}
      finishLabel="Dosyayı aç"
      testId="new-client"
      steps={[
        {
          id: "owner",
          label: term("owner"),
          description: "Kayıtlıysa seçin; değilse bilgilerini yazın.",
          render: () => (
            <FormGrid>
              <FormGridItem span={12}>
                <RecordChoice
                  channel="party.owner"
                  label={`Kayıtlı ${lower("owner")}`}
                  value={known}
                  onChange={setKnown}
                  placeholder="Ad ya da telefon"
                />
              </FormGridItem>
              {known === null && (
                <FormGridItem span={12}>{owner.draw(OWNER)}</FormGridItem>
              )}
            </FormGrid>
          ),
          validate: () => (known === null ? owner.check(OWNER) : null),
        },
        {
          id: "animal",
          label: term("animal"),
          render: () => animal.draw(ANIMAL),
          validate: () => animal.check(ANIMAL),
        },
        { id: "notice", label: "Aydınlatma", render: () => told.content },
      ]}
      onFinish={async () => {
        const done = written.current;
        done.owner ??=
          known?.id ?? (await call<Row>("party.owner:save", owner.toSave())).id;
        done.client ??= (
          await call<Row>("party.animal:save", {
            ...animal.toSave(),
            owner: done.owner,
          })
        ).id;
        await told.save(done.client, null);
        toast.success(`${String(animal.values["name"])} kaydedildi.`);
        if (isOnScreen())
          navigation.replace({ view: "client", id: done.client });
      }}
    />
  );
};

/** The new file's steps, a person's or an animal's by the program. */
const NewClientPage = (): ReactElement => {
  const { profile } = useEngine();
  return profile.clients === "animals" ? <NewAnimal /> : <NewPerson />;
};

export { NewClientPage };
