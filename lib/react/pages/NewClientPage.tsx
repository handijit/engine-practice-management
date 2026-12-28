import { todayIso } from "@handijitcom/app-kit";
import { useLoad } from "@handijitcom/app-kit/program-react";
import {
  DuplicateNotice,
  NewRecordPage,
  useNavigation,
  useOnScreen,
} from "@handijitcom/app-kit/react";
import { addMonths } from "@handijitcom/date";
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
  Text,
  toast,
} from "@handijitcom/ui";
import type { ReactElement, ReactNode } from "react";
import { useState } from "react";

import { useAsked } from "../asked";
import { useFields } from "../fields";
import type { Fields, KnownRecords } from "../fields";
import { RecordChoice, useEngine } from "../kit";
import type { Named, Page, Row } from "../kit";
import type { Route } from "../routes";

/** What a file cannot do without, and what is asked when it is known. */
const PERSON = ["name", "phone", "birth_date"] as const;
const PERSON_MORE = [
  "alert_note",
  "tax_number",
  "sex",
  "email",
  "address",
  "district",
  "city",
  "source_channel",
  "primary_staff",
  "file_no",
  "client_status",
  "opening_balance",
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
const ANIMAL = ["name", "species", "birth_date"] as const;
const ANIMAL_MORE = [
  "alert_note",
  "breed",
  "sex",
  "neutered",
  "color",
  "microchip",
  "passport_no",
  "primary_staff",
  "file_no",
  "client_status",
] as const;
const OWNER = ["name", "phone"] as const;
const OWNER_MORE = [
  "email",
  "address",
  "district",
  "city",
  "opening_balance",
] as const;
/** Until this age a relative answers for the person. */
const ADULT_AGE = 18;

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
    /** Until it is known whether there is a text to give, no file is opened. */
    load,
    /** What the file is opened with; null while nobody was told. */
    toSave: () =>
      isTold && notice !== null ? { notice: notice.id, channel } : null,
    content: (
      <FormGrid>
        <FormGridItem span={12}>
          {load.isLoading || load.error !== null ? null : notice === null ? (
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

/** Fields of another record in the page, under its name. */
const Part = ({
  title,
  hint,
  children,
}: {
  readonly title: string;
  readonly hint?: string;
  readonly children: ReactNode;
}): ReactElement => (
  <>
    <FormGrid>
      <FormGridItem span={12}>
        <strong>{title}</strong>
        {hint !== undefined && <Text>{hint}</Text>}
      </FormGridItem>
    </FormGrid>
    {children}
  </>
);

const hasProblemIn = (
  { problems }: Fields,
  drawn: readonly string[]
): boolean => problems.some((field) => drawn.includes(field));

/** Whether somebody born on a day is still a child today. */
const isChild = (birthDate: unknown): boolean =>
  typeof birthDate === "string" &&
  birthDate !== "" &&
  addMonths(birthDate, ADULT_AGE * 12) > todayIso();

/** The files or owners a typed name or phone may be of; nothing typed, the first of them. */
const useKnown = (
  record: "client" | "owner",
  onPick: (known: Named) => void
): KnownRecords => {
  const { call, lower } = useEngine();
  return {
    search: async (text) => {
      const { rows } = await call<Page<Row & Named>>(`party.${record}:list`, {
        ...(text.trim() === ""
          ? // The newest files: whoever was just written is most likely written again.
            record === "client"
            ? { sort: { field: "file_no", direction: "desc" } }
            : {}
          : { search: text }),
        limit: 8,
      });
      return rows.map((row) => ({
        value: row.id,
        label: row.name,
        description: [formatPhone(String(row["phone"] ?? "")), row["file_no"]]
          .filter((part) => typeof part === "string" && part !== "")
          .join(" · "),
      }));
    },
    onPick: ({ label, value }) => onPick({ id: value, name: label }),
    newLabel: (text) => `Yeni ${lower(record)}: ${text}`,
  };
};

/** Yeni danışan: a name, a phone, the notice; whom else to reach and who pays stand closed. */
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
  const ask = useAsked();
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
  // Whoever is registered has a file already: it is opened, not a second one.
  const known = useKnown("client", ({ id }) =>
    navigation.navigate({ view: "client", id })
  );
  const needsRelative = isChild(person.values["birth_date"]);
  const relation = (
    <Part
      title={term("relation")}
      hint={`${needsRelative ? "18 yaşından küçükler için rızayı veli ya da vasi verir. " : ""}Boş bırakabilir, sonra dosyadan ekleyebilirsiniz.`}
    >
      {relative.draw(RELATIVE, relative.isDirty)}
    </Part>
  );
  return (
    <NewRecordPage
      title={`Yeni ${lower("client")}`}
      isDirty={
        person.isDirty ||
        relative.isDirty ||
        policy.isDirty ||
        institution !== null ||
        told.isDirty
      }
      onCancel={() => navigation.navigate({ view: "clients" })}
      saveLabel="Dosyayı aç"
      reads={[told.load, same]}
      testId="new-client"
      hasMoreProblem={
        missing ||
        hasProblemIn(person, PERSON_MORE) ||
        hasProblemIn(policy, POLICY) ||
        (!needsRelative && hasProblemIn(relative, RELATIVE))
      }
      validate={() => {
        const isUnpaid = institution === null && policy.isDirty;
        setMissing(isUnpaid);
        const found = [
          person.check([...PERSON, ...PERSON_MORE]),
          relative.check(relative.isDirty ? RELATIVE : []),
          isUnpaid ? "Ödeyecek kurumu seçin." : null,
          policy.check(POLICY),
        ];
        return found.find((problem) => problem !== null) ?? null;
      }}
      more={
        <>
          {person.draw(PERSON_MORE)}
          {!needsRelative && relation}
          <Part
            title={term("institution")}
            hint="Ücretin bir payını sigorta ya da kurum ödüyorsa."
          >
            <RecordChoice
              channel="party.institution"
              label={term("institution")}
              value={institution}
              onChange={(picked) => {
                setInstitution(picked);
                setMissing(false);
              }}
              placeholder="Kurum adı"
              error={missing ? "Ödeyecek kurumu seçin." : undefined}
              hint="Listede yoksa önce Kurumlar sayfasından ekleyin."
            />
            {policy.draw(POLICY)}
          </Part>
        </>
      }
      onSave={async () => {
        const { id } = await ask(
          {
            client: person.toSave(),
            relation: relative.isDirty ? relative.toSave() : null,
            coverage:
              institution === null
                ? null
                : { ...policy.toSave(), institution: institution.id },
            told: told.toSave(),
          },
          (input) => call<{ id: string }>("party.enroll", input)
        );
        toast.success(`${name} kaydedildi.`);
        if (isOnScreen()) navigation.replace({ view: "client", id });
      }}
    >
      {notice}
      {person.draw(PERSON, true, { name: known, phone: known })}
      {needsRelative && relation}
      {told.content}
    </NewRecordPage>
  );
};

/** Yeni hayvan: its owner, found or new, the animal and the notice; the rest stands closed. */
const NewAnimal = ({
  owner: whose = null,
}: {
  readonly owner?: Named | null;
}): ReactElement => {
  const { call, lower, term } = useEngine();
  const navigation = useNavigation<Route>();
  const isOnScreen = useOnScreen();
  const [known, setKnown] = useState<Named | null>(whose);
  const owner = useFields("owner");
  const animal = useFields("animal");
  const told = useTold();
  const ask = useAsked();
  const registered = useKnown("owner", setKnown);
  const phone = String(owner.values["phone"] ?? "");
  // eslint-disable-next-line handijit/form-waits-for-its-reads -- it only offers the owner who has that phone; the service asks again when the file is saved
  const same = useLoad(
    () =>
      phone === ""
        ? Promise.resolve([])
        : call<readonly Named[]>("party.owner.find", { phone }),
    [phone]
  );
  return (
    <NewRecordPage
      title={`Yeni ${lower("animal")}`}
      isDirty={
        known !== whose || owner.isDirty || animal.isDirty || told.isDirty
      }
      onCancel={() => navigation.navigate({ view: "clients" })}
      saveLabel="Dosyayı aç"
      reads={[told.load]}
      testId="new-client"
      hasMoreProblem={
        hasProblemIn(owner, OWNER_MORE) || hasProblemIn(animal, ANIMAL_MORE)
      }
      validate={() => {
        const found = [
          owner.check(known === null ? [...OWNER, ...OWNER_MORE] : []),
          animal.check([...ANIMAL, ...ANIMAL_MORE]),
        ];
        return found.find((problem) => problem !== null) ?? null;
      }}
      more={
        <>
          {animal.draw(ANIMAL_MORE)}
          {known === null && (
            <Part title={term("owner")}>{owner.draw(OWNER_MORE)}</Part>
          )}
        </>
      }
      onSave={async () => {
        const { id } = await ask(
          {
            client: animal.toSave(),
            owner: known?.id ?? owner.toSave(),
            told: told.toSave(),
          },
          (input) => call<{ id: string }>("party.enroll", input)
        );
        toast.success(`${String(animal.values["name"])} kaydedildi.`);
        if (isOnScreen()) navigation.replace({ view: "client", id });
      }}
    >
      <Part
        title={term("owner")}
        hint="Adını ya da telefonunu yazın; kayıtlıysa çıkan listeden seçin."
      >
        {known !== null ? (
          <RecordChoice
            channel="party.owner"
            label={`Kayıtlı ${lower("owner")}`}
            value={known}
            onChange={setKnown}
            placeholder="Ad ya da telefon"
          />
        ) : (
          <>
            {owner.draw(OWNER, true, { name: registered, phone: registered })}
            <DuplicateNotice
              title="Bu telefon kayıtlı; onun hayvanı mı?"
              candidates={(same.data ?? []).map(({ id, name }) => ({
                id,
                label: name,
              }))}
              onOpen={(id) => navigation.navigate({ view: "owner", id })}
              onUse={(id) =>
                setKnown((same.data ?? []).find((row) => row.id === id) ?? null)
              }
            />
          </>
        )}
      </Part>
      <Part title={term("animal")}>{animal.draw(ANIMAL)}</Part>
      {told.content}
    </NewRecordPage>
  );
};

/** The new file on one screen, a person's or an animal's by the program. */
const NewClientPage = ({
  owner = null,
}: {
  readonly owner?: Named | null;
}): ReactElement => {
  const { profile } = useEngine();
  return profile.clients === "animals" ? (
    <NewAnimal owner={owner} />
  ) : (
    <NewPerson />
  );
};

export { NewClientPage };
