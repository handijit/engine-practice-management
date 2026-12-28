import { todayIso } from "@handijitcom/app-kit";
import { useLoad } from "@handijitcom/app-kit/program-react";
import { WholeNumberInput, WriteFormDialog } from "@handijitcom/app-kit/react";
import type { FormRead } from "@handijitcom/app-kit/react";
import { addDays, daysBetween } from "@handijitcom/date";
import {
  APPOINTMENT_KINDS,
  RESOURCE_KINDS,
} from "@handijitcom/engine-practice-management";
import {
  ChipGroup,
  DateField,
  Field,
  FormGrid,
  FormGridItem,
  formatMoney,
  Input,
  Select,
  Textarea,
  toast,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { useAsked } from "../asked";
import { LIST_LIMIT, RecordChoice, unfilled, useEngine, useSave } from "../kit";
import type { Named, Page, Row } from "../kit";
import { subjectOf } from "../menu";
import { minutesBetween, timeOf, whenText } from "../visit";
import type { Visit } from "../visit";

/** What Randevu ver opens with; every part may be changed. */
type BookingAsk = {
  readonly client?: Named | null;
  readonly group?: Named | null;
  readonly service?: Named | null;
  readonly staff?: string | null;
  /** A room or another place it was asked in. */
  readonly place?: string | null;
  /** A stay in a cage asks for its nights; left out, an hour is given. */
  readonly kind?: Visit["kind"];
  /** The day, or the moment when it is known. */
  readonly startsAt?: string;
  /** What it answers: a row of Takip, a waiting request, a plan's item. */
  readonly followup?: string;
  readonly waitlist?: string;
  readonly planItem?: string;
  /** What of a plan the client agreed to on the spot: written with the hour, in one go. */
  readonly accepts?: {
    readonly plan: string;
    readonly items: readonly string[];
    /** What they come to, in kuruş. */
    readonly total: number;
  };
  /** The appointment that is changed; without it a new one is given. */
  readonly visit?: Visit;
};

type Slot = {
  readonly startsAt: string;
  readonly holds: readonly {
    readonly name: string;
    readonly staff: string | null;
  }[];
};

const ANYONE = "";
const SLOTS = 12;
/** A full day offers the first times of the weeks after it. */
const NEXT_SLOTS = 6;
const LOOK_AHEAD_DAYS = 30;
/** When a stay begins and ends until another hour is written. */
const STAY_TIME = "12:00";

type Choice = { readonly id: string; readonly name: string };

/** Who works here, and the places an appointment may take. */
const useHolders = (): {
  readonly staff: readonly Choice[];
  readonly places: readonly Choice[];
  /** Whether somebody can stay the night in one of them. */
  readonly hasNights: boolean;
  /** The read itself, for the form that chooses among them. */
  readonly load: FormRead;
} => {
  const { call, profile } = useEngine();
  const load = useLoad(async () => {
    const [staff, places] = await Promise.all([
      call<Page<Row & Named>>("staff.employee:list", {
        filters: { active: true },
        limit: LIST_LIMIT,
      }),
      call<Page<Row & Named>>("calendar.resource:list", { limit: LIST_LIMIT }),
    ]);
    return {
      hasNights: places.rows.some(
        (row) => row["in_service"] !== false && row["all_day"] === true
      ),
      staff: staff.rows,
      places: places.rows
        .filter((row) => row["in_service"] !== false)
        .map((row) => {
          const kind = RESOURCE_KINDS.find(
            ({ value }) => value === row["resource_kind"]
          );
          return {
            id: row.id,
            name: `${row.name}${kind === undefined ? "" : ` (${profile.text(kind.label)})`}`,
          };
        }),
    };
  }, []);
  return {
    ...(load.data ?? { staff: [], places: [], hasNights: false }),
    load,
  };
};

/** One of a few, or "Fark etmez". */
const ChoiceField = ({
  label,
  options,
  value,
  onChange,
  none = "Fark etmez",
  isRequired = false,
  error,
}: {
  readonly label: string;
  readonly options: readonly Choice[];
  readonly value: string;
  readonly onChange: (id: string) => void;
  readonly none?: string;
  readonly isRequired?: boolean;
  readonly error?: string | undefined;
}): ReactElement => (
  <Field label={label} isRequired={isRequired} error={error}>
    {({ id }) => (
      <Select<string>
        id={id}
        label={label}
        options={[
          { value: ANYONE, label: none },
          ...options.map(({ id: value_, name }) => ({
            value: value_,
            label: name,
          })),
        ]}
        value={value}
        onChange={onChange}
      />
    )}
  </Field>
);

const TimeField = ({
  label,
  value,
  onChange,
  error,
  hint,
}: {
  readonly label: string;
  readonly value: string;
  readonly onChange: (time: string) => void;
  readonly hint?: string | undefined;
  readonly error?: string | undefined;
}): ReactElement => (
  <Field label={label} isRequired error={error} hint={hint}>
    {(props) => (
      <Input
        {...props}
        type="time"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    )}
  </Field>
);

/** The hour on this computer's clock. */
const clockNow = (): string => new Date().toTimeString().slice(0, 5);

/** Who does it: one of the staff, or one written here for the first time. */
const StaffField = ({
  value,
  onChange,
  error,
  isRequired = false,
}: {
  readonly value: Named | null;
  readonly onChange: (staff: Named | null) => void;
  readonly error?: string | undefined;
  readonly isRequired?: boolean;
}): ReactElement => {
  const { term } = useEngine();
  return (
    <RecordChoice
      channel="staff.employee"
      filters={ACTIVE}
      label={term("staff")}
      value={value}
      onChange={onChange}
      none={isRequired ? "Seçin" : "Fark etmez"}
      isRequired={isRequired}
      error={error}
    />
  );
};
const ACTIVE = { active: true } as const;

/** Who was asked for; where one person works, that one until another is chosen. */
const useStaff = (
  people: readonly Choice[],
  asked: string | null,
  isNew = true
): readonly [Named | null, (staff: Named | null) => void] => {
  const [chosen, setChosen] = useState<Named | null | undefined>(undefined);
  const [only, ...others] = people;
  const first =
    asked === null
      ? isNew && others.length === 0
        ? only
        : undefined
      : (people.find(({ id }) => id === asked) ?? { id: asked, name: "" });
  return [chosen === undefined ? (first ?? null) : chosen, setChosen];
};

/** Somebody whose file is not opened yet. */
const NEW = "new";

/** The place a visit already takes beside its staff. */
const placeOf = (visit: Visit | undefined): string | null =>
  visit?.holds.find(({ kind }) => kind !== "person")?.id ?? null;
const staffOf = (visit: Visit | undefined): string | null =>
  visit?.holds.find(({ staff }) => staff !== null)?.staff ?? null;

/**
 * Randevu ver: who, for what, with whom and which day; the hours that fit come as chips. What
 * stands against an hour is said, and a reason written goes past it.
 */
const BookingDialog = ({
  ask,
  onClose,
  onBooked,
}: {
  readonly ask: BookingAsk;
  readonly onClose: () => void;
  readonly onBooked: (id: string) => void;
}): ReactElement => {
  const { call, lower, print, profile, term } = useEngine();
  const accept = useAsked();
  const { accepts, visit } = ask;
  const today = todayIso();
  // What it answers is one person's: the hour is not given to another in its place.
  const isTheirs =
    (visit !== undefined &&
      (visit.group !== null || visit.planItem !== null)) ||
    ask.group != null ||
    (ask.client != null &&
      [ask.followup, ask.waitlist, ask.planItem, accepts].some(
        (each) => each !== undefined
      ));
  const isGroup = (visit?.group ?? ask.group?.id ?? null) !== null;
  const [client, setClient] = useState<Named | null>(
    visit === undefined
      ? (ask.group ?? ask.client ?? null)
      : { id: visit.group ?? visit.client ?? "", name: visit.who }
  );
  const [picked, setService] = useState<Named | null | undefined>(
    visit === undefined
      ? (ask.service ?? undefined)
      : { id: visit.service, name: visit.serviceName }
  );
  const [kind, setKind] = useState<Visit["kind"]>(
    visit?.kind ?? ask.kind ?? "normal"
  );
  const isStay = kind === "overnight";
  // Until one is chosen here: the file's last service, or the one given most often.
  const usual = useLoad(
    async () =>
      picked == null
        ? (
            await call<{ service: Named | null }>("calendar.usualService", {
              client:
                isGroup || client?.id === NEW ? null : (client?.id ?? null),
              kind: isStay ? "overnight" : "visit",
            })
          ).service
        : null,
    [client?.id, picked == null, isGroup, isStay]
  );
  const service = picked === undefined ? (usual.data ?? null) : picked;
  const holders = useHolders();
  const [staff, setStaff] = useStaff(
    holders.staff,
    staffOf(visit) ?? ask.staff ?? null,
    visit === undefined
  );
  /** Of somebody new, who calls for the first time; their file is opened with the hour. */
  const [phone, setPhone] = useState("");
  const isNewClient = client?.id === NEW;
  // An animal's file needs its owner: it is opened on its own page.
  const addsClient = !isGroup && subjectOf(profile) === "client";
  const [place, setPlace] = useState(placeOf(visit) ?? ask.place ?? ANYONE);
  const [address, setAddress] = useState(visit?.address ?? "");
  const [note, setNote] = useState(visit?.note ?? "");
  const first = visit?.startsAt ?? ask.startsAt;
  const [day, setDay] = useState(first?.slice(0, 10) ?? today);
  const [written, setTime] = useState(
    first !== undefined && first.length > 10 ? timeOf(first) : ""
  );
  const [minutes, setMinutes] = useState(
    visit === undefined || visit.kind === "overnight"
      ? ""
      : String(minutesBetween(visit.startsAt, visit.endsAt))
  );
  const time = written === "" && isStay ? STAY_TIME : written;
  const stay = visit?.kind === "overnight" ? visit : null;
  const [nights, setNights] = useState(
    stay === null
      ? "1"
      : String(
          daysBetween(stay.startsAt.slice(0, 10), stay.endsAt.slice(0, 10))
        )
  );
  const [leavesAt, setLeavesAt] = useState(
    stay === null ? STAY_TIME : timeOf(stay.endsAt)
  );
  const [override, setOverride] = useState("");
  /** The hour and the people it was refused for: another one is asked about anew. */
  const [refused, setRefused] = useState<string | null>(null);
  const save = useSave([
    "client",
    "phone",
    "service",
    "staff",
    "startsAt",
    "endsAt",
    "minutes",
    "address",
    "override",
  ]);
  const leavesOn =
    day === "" || nights === "" ? "" : addDays(day, Number(nights));
  const holds = {
    staff: staff?.id ?? null,
    resources: [
      ...(place === ANYONE ? [] : [place]),
      // What else it takes is kept as it is.
      ...(visit?.holds ?? [])
        .filter((held) => held.staff === null && held.id !== placeOf(visit))
        .map((held) => held.id),
    ],
  };
  const length = minutes.trim() === "" ? null : Number(minutes);
  const asked = {
    service: service?.id ?? null,
    client: isGroup || isNewClient ? null : (client?.id ?? null),
    appointment: visit?.id ?? null,
    minutes: length,
    ...holds,
  };
  const isAskable =
    asked.service !== null &&
    !isStay &&
    day >= today &&
    (length === null || length >= 5);
  const suggestion = useLoad(async () => {
    if (!isAskable) return null;
    const find = (from: string, to: string, limit: number) =>
      call<{ slots: readonly Slot[] }>("calendar.slots.suggest", {
        ...asked,
        from,
        to,
        limit,
      });
    const { slots: onDay } = await find(day, day, SLOTS);
    if (onDay.length > 0) return { slots: onDay, isLater: false };
    const later = await find(
      addDays(day, 1),
      addDays(day, LOOK_AHEAD_DAYS),
      NEXT_SLOTS
    );
    return { slots: later.slots, isLater: true };
  }, [JSON.stringify(asked), day, isAskable]);
  const slots = suggestion.data?.slots ?? [];
  const isLater = suggestion.data?.isLater === true;
  const startsAt = time === "" ? null : `${day}T${time}`;
  const wanted = JSON.stringify([
    startsAt,
    asked.service,
    holds,
    length,
    nights,
    leavesAt,
  ]);
  const isConflict =
    refused === wanted && (save.code === "CONFLICT" || override !== "");
  /** Nobody is given an hour that is over; one that was forgotten is still written. */
  const isPast = startsAt !== null && startsAt < `${today}T${clockNow()}`;
  const who = isGroup ? term("group") : term("client");
  const submit = async (): Promise<void> => {
    let booked: string | null = null;
    // Nobody was chosen: the hour's own person is taken.
    const free =
      holds.staff === null
        ? slots
            .find((slot) => slot.startsAt === startsAt)
            ?.holds.find((held) => held.staff !== null)?.staff
        : null;
    setRefused(wanted);
    const isDone = await save.run(async () => {
      let who = client?.id;
      if (isNewClient) {
        const { id } = await accept(
          {
            client: {
              name: client.name,
              ...(phone.trim() === "" ? {} : { phone }),
            },
          },
          (input) => call<{ id: string }>("party.enroll", input)
        );
        // A refused hour is asked again; the file is not opened twice.
        setClient({ id, name: client.name });
        who = id;
      }
      ({ id: booked } = await call<{ id: string }>("calendar.book", {
        ...asked,
        client: isGroup ? null : who,
        group: isGroup ? who : null,
        staff: holds.staff ?? free ?? null,
        startsAt,
        minutes: isStay ? null : length,
        endsAt: isStay ? `${leavesOn}T${leavesAt}` : null,
        kind,
        address,
        note,
        planItem: visit?.planItem ?? ask.planItem ?? null,
        waitlist: ask.waitlist ?? null,
        followup: ask.followup ?? null,
        accepts:
          accepts === undefined
            ? null
            : { plan: accepts.plan, items: accepts.items },
        override: !isConflict || override.trim() === "" ? null : override,
      }));
    }, [
      ...unfilled(
        "client",
        client?.id ?? "",
        "Kime randevu verileceğini seçin."
      ),
      ...unfilled("service", service?.id ?? "", "Hizmeti seçin."),
      ...unfilled("startsAt", time, "Saati seçin."),
      ...(isStay
        ? unfilled("endsAt", leavesOn, "Kaç gece kalacağını yazın.")
        : []),
    ]);
    if (!isDone || booked === null) return;
    const id: string = booked;
    toast.success(
      visit === undefined
        ? `${accepts === undefined ? "" : "Plan kabul edildi. "}Randevu verildi: ${whenText(startsAt as string)}.`
        : "Randevu değişti.",
      {
        action: {
          label: "Randevuyu yazdır",
          onClick: () => void print({ output: "appointment-card", record: id }),
        },
      }
    );
    onBooked(id);
  };
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={
        visit !== undefined
          ? "Randevuyu değiştir"
          : accepts === undefined
            ? "Randevu ver"
            : "Kabul etti, randevu ver"
      }
      {...(accepts === undefined
        ? {}
        : {
            description: `${String(accepts.items.length)} kalem kabul edildi yazılır, toplam ${formatMoney(accepts.total)}. İlk işin randevusunu verin.`,
          })}
      submitLabel={isConflict ? "Yine de kaydet" : "Randevuyu kaydet"}
      isSubmitting={save.isSaving}
      isDirty={client !== null && service !== null && time !== ""}
      error={save.code === "CONFLICT" ? null : save.error}
      reads={[
        usual,
        holders.load,
        // Whoever is free then is taken from the hours; one who was chosen needs none of them.
        ...(holds.staff === null ? [suggestion] : []),
      ]}
      onSubmit={submit}
      size="standard"
      testId="booking-dialog"
    >
      <FormGrid>
        <FormGridItem span={6}>
          {!isTheirs ? (
            <RecordChoice
              channel="party.dossier"
              label={who}
              value={client}
              onChange={setClient}
              error={save.fieldError("client")}
              isRequired
              {...(addsClient
                ? {
                    add: {
                      one: `yeni ${lower("client")}`,
                      run: (name: string) => ({ id: NEW, name }),
                    },
                  }
                : {})}
            />
          ) : (
            <Field label={who}>
              {(props) => (
                <Input {...props} value={client?.name ?? ""} readOnly />
              )}
            </Field>
          )}
        </FormGridItem>
        <FormGridItem span={6}>
          <RecordChoice
            channel="services.service"
            label={term("service")}
            value={service}
            onChange={setService}
            error={save.fieldError("service")}
            placeholder="Ad ya da kod"
            isRequired
          />
        </FormGridItem>
        {isNewClient && (
          <FormGridItem span={6}>
            <Field
              label="Telefon"
              hint="Dosyası randevuyla birlikte açılır; öteki bilgileri sonra yazarsınız."
              error={save.fieldError("phone")}
            >
              {(props) => (
                <Input
                  {...props}
                  type="tel"
                  value={phone}
                  onChange={(event) => setPhone(event.target.value)}
                />
              )}
            </Field>
          </FormGridItem>
        )}
        <FormGridItem span={6}>
          <StaffField
            value={staff}
            onChange={setStaff}
            error={save.fieldError("staff")}
          />
        </FormGridItem>
        {holders.places.length > 0 && (
          <FormGridItem span={6}>
            <ChoiceField
              label={term("resource")}
              options={holders.places}
              value={place}
              onChange={setPlace}
              none="Ayrılmasın"
            />
          </FormGridItem>
        )}
        <FormGridItem span={12}>
          <Field label="Yer">
            {({ id }) => (
              <ChipGroup<Visit["kind"]>
                id={id}
                label="Yer"
                options={APPOINTMENT_KINDS.filter(
                  ({ value }) =>
                    value !== "overnight" || holders.hasNights || isStay
                )}
                value={kind}
                onChange={(next) => {
                  if (next !== null) setKind(next);
                }}
              />
            )}
          </Field>
        </FormGridItem>
        {kind === "home_visit" && (
          <FormGridItem span={12}>
            <Field label="Adres" isRequired error={save.fieldError("address")}>
              {(props) => (
                <Input
                  {...props}
                  value={address}
                  onChange={(event) => setAddress(event.target.value)}
                />
              )}
            </Field>
          </FormGridItem>
        )}
        <FormGridItem span={4}>
          <Field label={isStay ? "Giriş günü" : "Gün"} isRequired>
            {(props) => (
              <DateField
                {...props}
                value={day}
                onChange={(event) => setDay(event.target.value)}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={4}>
          <TimeField
            label={isStay ? "Giriş saati" : "Saat"}
            value={time}
            onChange={setTime}
            error={save.fieldError("startsAt")}
            hint={
              isPast && visit === undefined
                ? "Bu saat geçti; randevu geçmişe yazılır."
                : undefined
            }
          />
        </FormGridItem>
        {isStay ? (
          <>
            <FormGridItem span={4}>
              <Field
                label="Kaç gece"
                isRequired
                hint={
                  leavesOn === ""
                    ? undefined
                    : `Çıkış: ${whenText(`${leavesOn}T${leavesAt}`)}`
                }
                error={save.fieldError("endsAt")}
              >
                {(props) => (
                  <WholeNumberInput
                    {...props}
                    value={nights}
                    onChange={setNights}
                  />
                )}
              </Field>
            </FormGridItem>
            <FormGridItem span={4}>
              <TimeField
                label="Çıkış saati"
                value={leavesAt}
                onChange={setLeavesAt}
              />
            </FormGridItem>
          </>
        ) : (
          <FormGridItem span={4}>
            <Field label="Süre (dakika)" error={save.fieldError("minutes")}>
              {(props) => (
                <WholeNumberInput
                  {...props}
                  value={minutes}
                  onChange={setMinutes}
                  placeholder={`${term("service")} süresi`}
                />
              )}
            </Field>
          </FormGridItem>
        )}
        {!isStay && (
          <FormGridItem span={12}>
            <Field
              label="Uygun saatler"
              hint={
                suggestion.data === null
                  ? "Önce hizmeti seçin; uygun saatler burada çıkar."
                  : !isLater
                    ? undefined
                    : slots.length === 0
                      ? holders.staff.length === 0
                        ? `Boş saatler için önce ${lower("staff.acc")} yazın.`
                        : "Önümüzdeki 30 günde boş saat yok; saati kendiniz yazabilirsiniz."
                      : "Bu gün yer yok. En yakın uygun saatler:"
              }
            >
              {({ id, "aria-describedby": describedBy }) => (
                <ChipGroup<string>
                  id={id}
                  {...(describedBy === undefined
                    ? {}
                    : { "aria-describedby": describedBy })}
                  label="Uygun saatler"
                  options={slots.map((slot) => ({
                    value: slot.startsAt,
                    label: [
                      isLater ? whenText(slot.startsAt) : timeOf(slot.startsAt),
                      ...(holds.staff === null
                        ? [
                            slot.holds.find((held) => held.staff !== null)
                              ?.name ?? "",
                          ]
                        : []),
                    ]
                      .join(" ")
                      .trim(),
                  }))}
                  value={
                    slots.some((slot) => slot.startsAt === startsAt)
                      ? startsAt
                      : null
                  }
                  onChange={(slot) => {
                    if (slot === null) return;
                    setDay(slot.slice(0, 10));
                    setTime(timeOf(slot));
                  }}
                />
              )}
            </Field>
          </FormGridItem>
        )}
        <FormGridItem span={12}>
          <Field label="Not">
            {(props) => (
              <Input
                {...props}
                value={note}
                onChange={(event) => setNote(event.target.value)}
              />
            )}
          </Field>
        </FormGridItem>
        {isConflict && (
          <FormGridItem span={12}>
            <Field
              label="Yine de verme nedeni"
              isRequired
              // What stands against it is said here, where the focus goes: it is below the hours.
              error={
                save.fieldError("override") ??
                (save.code === "CONFLICT"
                  ? (save.error ?? undefined)
                  : undefined)
              }
            >
              {(props) => (
                <Textarea
                  {...props}
                  rows={2}
                  value={override}
                  onChange={(event) => setOverride(event.target.value)}
                />
              )}
            </Field>
          </FormGridItem>
        )}
      </FormGrid>
    </WriteFormDialog>
  );
};

export type { BookingAsk, Choice };
export {
  ANYONE,
  BookingDialog,
  ChoiceField,
  StaffField,
  TimeField,
  useHolders,
  useStaff,
};
