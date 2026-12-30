import {
  sayError,
  useEngine as useKitEngine,
  useFormSave as useSave,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import type {
  Engine,
  FieldProblem,
  Load,
} from "@handijitcom/app-kit/program-react";
import {
  useOpen as useOpenRoute,
  WriteButton,
} from "@handijitcom/app-kit/react";
import type { FormRead } from "@handijitcom/app-kit/react";
import {
  CLIENT_STATUSES,
  lowerText,
} from "@handijitcom/engine-practice-management";
import type { PracticeProgramDefinition } from "@handijitcom/engine-practice-management";
import {
  Alert,
  Combobox,
  Field,
  formatMoney,
  formatPhone,
  Input,
  MoneyInput,
  toast,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { FieldChildProps, StatusTone } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useId, useState } from "react";

import type { Route } from "./routes";

/** A record list's page as `<record>:list` answers it. */
type Page<Row> = { readonly rows: readonly Row[]; readonly total: number };
type Named = { readonly id: string; readonly name: string };
/** Any record's row: its id, its version and its fields. */
type Row = Readonly<Record<string, unknown>> & {
  readonly id: string;
  readonly version: number;
};

/** The most rows a read of a naturally small list takes (staff, places, one plan's lines). */
const LIST_LIMIT = 200;

const useEngine = (): Engine<PracticeProgramDefinition> => {
  const engine = useKitEngine<PracticeProgramDefinition>();
  return { ...engine, lower: (key) => lowerText(engine.term(key)) };
};

/**
 * What opens a record's page, for a `Reference`; nothing without an id. A drawer or a window hands
 * over its `onClose` as `onLeave`: its page stays in its tab, and must not be found covered by it.
 */
const useOpen = (
  onLeave?: () => void
): ReturnType<typeof useOpenRoute<Route>> => {
  const open = useOpenRoute<Route>();
  return (view, id) => {
    const go = open(view, id);
    return go === undefined || onLeave === undefined
      ? go
      : () => {
          onLeave();
          go();
        };
  };
};

/** A person's or an animal's file as its list and its page read it. */
type ClientRow = Row & {
  readonly name: string;
  readonly file_no: string;
  readonly phone?: string | null;
  /** The number of the relative to be told, for a file without one of its own. */
  readonly relative_phone?: string | null;
  readonly email?: string | null;
  readonly tax_number?: string | null;
  readonly address?: string | null;
  readonly district?: string | null;
  readonly city?: string | null;
  readonly owner?: string;
  readonly owner_name?: string;
  readonly owner_phone?: string | null;
  readonly species?: string | null;
  readonly breed?: string | null;
  readonly neutered?: string | null;
  readonly color?: string | null;
  readonly microchip?: string | null;
  readonly passport_no?: string | null;
  readonly birth_date: string | null;
  readonly sex: string;
  readonly client_status: string;
  readonly source_channel: string | null;
  readonly alert_note: string | null;
  readonly primary_staff: string | null;
  readonly last_visit: string | null;
  readonly balance?: number | null;
};

/** An account now (`party.account.state`). */
type AccountNow = {
  readonly balance: number;
  /** What is due by today, or next: offered when money is taken. */
  readonly payNow: number;
  readonly overdueAmount: number;
  readonly dueDate: string | null;
};

type Badge = { readonly label: string; readonly tone: StatusTone };

const STATUS_TONES: Readonly<Record<string, StatusTone>> = {
  active: "info",
  prospect: "warning",
  passive: "neutral",
  deceased: "neutral",
};
/** The badge of a file's state (ux/practice-management.md section 2). */
const statusBadge = (status: string): Badge => ({
  label: labelOf(CLIENT_STATUSES, status),
  tone: STATUS_TONES[status] ?? "neutral",
});

type Option = { readonly value: string; readonly label: string };

/** A choice's word; nothing for a value the list does not have. */
const labelOf = (options: readonly Option[], value: unknown): string =>
  options.find((option) => option.value === value)?.label ?? "";

/** Runs an act of a page; a refusal is said in its own sentence. */
const act = async (work: () => Promise<unknown>): Promise<void> => {
  try {
    await work();
  } catch (cause) {
    toast.error(sayError(cause));
  }
};

/**
 * `useLoad` of what is chosen: its value is only ever of the present `key`. The last choice's is not
 * drawn under this one's name while its own is on its way.
 */
const useLoadOf = <Value,>(
  read: () => Promise<Value>,
  key: string,
  round = 0
): Load<Value> => {
  const load = useLoad(
    async () => ({ key, value: await read() }),
    [key, round]
  );
  return {
    ...load,
    data: load.data?.key === key ? load.data.value : null,
  };
};

/** What is wrong with a list of choices, said under it: a list is no field of its own. */
const ListProblem = ({
  text,
}: {
  readonly text: string | undefined;
}): ReactElement | null =>
  text === undefined ? null : (
    <Alert tone="danger" variant="inline">
      {text}
    </Alert>
  );

/**
 * A line whose card is read when it is added: until it stands in the form it is one of the form's
 * reads, and nothing is saved without it. A card that cannot be read is said, and adds nothing.
 */
const useAdding = (): {
  readonly read: FormRead;
  readonly add: (work: () => Promise<void>) => Promise<void>;
} => {
  const [reading, setReading] = useState(0);
  return {
    read: { isLoading: reading > 0, error: null, reload: () => undefined },
    add: async (work) => {
      setReading((count) => count + 1);
      await act(work);
      setReading((count) => count - 1);
    },
  };
};

/** The problem of a required text left empty; none when it is filled. */
const unfilled = (
  field: string,
  value: string,
  message = "Bu alanı doldurun."
): readonly FieldProblem[] => (value.trim() === "" ? [{ field, message }] : []);

/** What tells a record from its like in a choice: a person's phone, the price of what is sold. */
const detailOf = (
  row: Row,
  isPriced: boolean
): { readonly description?: string } => {
  const phone = row["phone"] ?? row["owner_phone"];
  const price = row["sale_price"];
  if (typeof phone === "string" && phone !== "")
    return { description: formatPhone(phone) };
  return isPriced && typeof price === "number" && price > 0
    ? { description: formatMoney(Math.round(price / 100)) }
    : {};
};

/** A record picked by searching its name: a file, an institution, a service. */
const RecordChoice = ({
  channel = "",
  source = `${channel}:list`,
  label,
  value,
  onChange,
  error,
  hint,
  filters,
  exclude,
  placeholder = "Ad ya da numara",
  isRequired = false,
  none = "Seçin",
  isPriced = false,
  add,
}: {
  /** The record's channels (`party.dossier`). */
  readonly channel?: string;
  /** The operation that finds them, instead of a record's own list. */
  readonly source?: string;
  readonly label: string;
  readonly value: Named | null;
  readonly onChange: (row: Named | null) => void;
  readonly error?: string | undefined;
  readonly hint?: string | undefined;
  readonly filters?: Readonly<Record<string, unknown>>;
  /** One that is not offered (the file already kept). */
  readonly exclude?: string;
  readonly placeholder?: string;
  readonly isRequired?: boolean;
  /** What stands there until one is chosen. */
  readonly none?: string;
  /** Says the price beside the name: where money is written (a sale, a charge, a plan), nowhere else. */
  readonly isPriced?: boolean;
  /** Adds the one whose name was written and not found; a person of the staff is by itself. */
  readonly add?: {
    readonly one: string;
    readonly run: (name: string) => Named | Promise<Named>;
  };
}): ReactElement => {
  const { call, lower } = useEngine();
  const [search, setSearch] = useState("");
  const adding =
    add ??
    (channel === "staff.employee"
      ? {
          one: lower("staff"),
          run: (name: string) =>
            call<Named>("staff.employee:save", { name }).then(
              ({ id, name: saved }) => ({ id, name: saved })
            ),
        }
      : undefined);
  const page = useLoad(
    () =>
      call<Page<Row & Named>>(source, {
        ...(search === "" ? {} : { search }),
        ...(filters === undefined ? {} : { filters }),
        limit: 20,
      }),
    [source, search]
  );
  const rows = (page.data?.rows ?? []).filter((row) => row.id !== exclude);
  const options = rows.map((row) => ({
    value: row.id,
    label: [row.name, row["file_no"], row["owner_name"], row["detail"]]
      .filter((part) => typeof part === "string" && part !== "")
      .join(" · "),
    ...detailOf(row, isPriced),
  }));
  const chosen =
    value === null || options.some((option) => option.value === value.id)
      ? options
      : [{ value: value.id, label: value.name }, ...options];
  return (
    <Field
      label={label}
      isRequired={isRequired}
      error={error}
      {...(hint === undefined ? {} : { hint })}
    >
      {({ id, ...aria }) => (
        <Combobox<string>
          {...aria}
          id={id}
          label={label}
          options={chosen}
          value={value?.id ?? null}
          onChange={(picked) => {
            const row = rows.find((each) => each.id === picked);
            onChange(row === undefined ? null : { id: row.id, name: row.name });
          }}
          onSearch={setSearch}
          isLoading={page.isLoading}
          {...(adding === undefined
            ? {}
            : {
                // Written only when it is pressed: going on to the next field adds nobody.
                onCreate: (name) => {
                  void act(async () => {
                    onChange(await adding.run(name));
                  });
                },
              })}
          labels={{
            placeholder: none,
            searchPlaceholder: placeholder,
            emptyMessage:
              adding === undefined
                ? "Bulunamadı."
                : `Henüz yok. Adını yazın, ${adding.one} olarak ekleyin.`,
            clearLabel: "Seçimi kaldır",
            ...(adding === undefined
              ? {}
              : {
                  create: (name: string) =>
                    `+ “${name}” adıyla ${adding.one} ekle`,
                }),
          }}
        />
      )}
    </Field>
  );
};

/** An amount asked for in a form, in kuruş. */
const MoneyField = ({
  label,
  value,
  onChange,
  error,
  hint,
  isRequired = false,
}: {
  readonly label: string;
  readonly value: number | null;
  readonly onChange: (value: number | null) => void;
  readonly error?: string | undefined;
  readonly hint?: string | undefined;
  readonly isRequired?: boolean;
}): ReactElement => (
  <Field label={label} isRequired={isRequired} error={error} hint={hint}>
    {(props) => (
      <MoneyInput
        {...props}
        minorDigits={2}
        currency="TL"
        value={value}
        onChange={onChange}
      />
    )}
  </Field>
);

/** An act of a table's row; the row's own press opens the row. */
const RowButton = ({
  label,
  onClick,
  isWrite = true,
  reads,
}: {
  readonly label: string;
  /** The promise of its work: the button is at work until then. */
  readonly onClick: () => void | Promise<void>;
  readonly isWrite?: boolean;
  /** What the act stands on: closed until it has arrived. */
  readonly reads?: readonly FormRead[];
}): ReactElement => (
  <WriteButton
    type="button"
    isWrite={isWrite}
    {...(reads === undefined ? {} : { reads })}
    variant={UIVariant.SECONDARY}
    size={UISize.XSMALL}
    onClick={(event) => {
      event.stopPropagation();
      return onClick();
    }}
  >
    {label}
  </WriteButton>
);

/** A sentence's first letter in capitals, the Turkish way. */
const capital = (text: string): string =>
  `${text.charAt(0).toLocaleUpperCase("tr-TR")}${text.slice(1)}`;

/** The box of `WordField`, for a record's dialog that draws the field around it itself. */
const WordInput = ({
  control,
  value,
  onChange,
  words,
}: {
  readonly control: FieldChildProps;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly words: readonly string[];
}): ReactElement => {
  const list = useId();
  return (
    <>
      <Input
        {...control}
        list={list}
        maxLength={120}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      <datalist id={list}>
        {words.map((word) => (
          <option key={word} value={word} />
        ))}
      </datalist>
    </>
  );
};

/** A word typed freely, those typed before offered. */
const WordField = ({
  label,
  value,
  onChange,
  words,
  error,
  isRequired = false,
}: {
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly words: readonly string[];
  readonly error?: string | undefined;
  readonly isRequired?: boolean;
}): ReactElement => (
  <Field label={label} isRequired={isRequired} error={error}>
    {(control) => (
      <WordInput
        control={control}
        value={value}
        onChange={onChange}
        words={words}
      />
    )}
  </Field>
);

export type { AccountNow, Badge, ClientRow, FieldProblem, Named, Page, Row };
export {
  act,
  capital,
  labelOf,
  LIST_LIMIT,
  ListProblem,
  MoneyField,
  RecordChoice,
  RowButton,
  sayError,
  statusBadge,
  unfilled,
  useAdding,
  useEngine,
  useLoadOf,
  useOpen,
  useSave,
  WordField,
  WordInput,
};
