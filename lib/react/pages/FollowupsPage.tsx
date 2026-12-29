import { formatDay, todayIso } from "@handijitcom/app-kit";
import {
  readAll,
  RecordListSettings,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  Reference,
  useNavigation,
  useReadOnly,
  WriteFormDialog,
  useTabState,
} from "@handijitcom/app-kit/react";
import { FOLLOWUP_STATUS_TONES } from "@handijitcom/domain-reminder";
import type { FollowupResult } from "@handijitcom/domain-reminder";
import { FollowupResultDialog } from "@handijitcom/domain-reminder/react";
import {
  FOLLOWUP_STATUSES,
  FOLLOWUP_TABS,
  isFollowupKindOf,
} from "@handijitcom/engine-practice-management";
import {
  dateCell,
  DateField,
  Field,
  formatPhone,
  FormGrid,
  FormGridItem,
  IconButton,
  Input,
  Menu,
  Select,
  selectCell,
  StatusBadge,
  toast,
} from "@handijitcom/ui";
import type { MenuItem } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";
import { ThreeDots } from "react-bootstrap-icons";

import { rowActions } from "../cells";
import { inUse, name as nameColumn, text } from "../columns";
import { BookingDialog } from "../dialogs/booking";
import { Message } from "../dialogs/message";
import type { Recipient } from "../dialogs/message";
import {
  act,
  labelOf,
  RecordChoice,
  RowButton,
  sayError,
  unfilled,
  useEngine,
  useOpen,
  useSave,
} from "../kit";
import type { Named, Row } from "../kit";
import { ListScreen, listTab } from "../list";
import type { PanelTab } from "../list";
import type { FollowupsTab, Route } from "../routes";

/** Somebody to call (`followups.list`). */
type Followup = {
  readonly id: string;
  readonly version: number;
  readonly kind: string;
  readonly kindLabel: string;
  readonly status: (typeof FOLLOWUP_STATUSES)[number]["value"];
  readonly client: string;
  readonly name: string;
  readonly detail: string;
  readonly nextOn: string;
  readonly attempts: number;
  readonly note: string;
  readonly staff: string | null;
  readonly staffName: string | null;
  readonly isLate: boolean;
  readonly service: Named | null;
  readonly recipient: Recipient;
};
type View = "done" | "due" | "later";
type Dialog =
  | { readonly kind: "add" }
  | {
      readonly kind: "book" | "message" | "postpone" | "result";
      readonly row: Followup;
    };

/** A call that is nobody's in particular. */
const NOBODY = "";

const VIEWS = [
  { value: "due", label: "Bugün aranacaklar" },
  { value: "later", label: "Sonra aranacaklar" },
  { value: "done", label: "Sonuçlananlar" },
] as const satisfies readonly {
  readonly value: View;
  readonly label: string;
}[];
const EMPTY: Readonly<Record<View, string>> = {
  due: "Bugün aranacak kimse yok.",
  later: "Sonraya bırakılan kimse yok.",
  done: "Henüz sonuçlanan arama yok.",
};

/** Who is called and at what number: an animal's owner, or a child's relative, by their name. */
const Called = ({
  to: { name, phone, role },
}: {
  readonly to: Recipient;
}): ReactElement => (
  <small className="hd-practice-sub">
    {role !== "self" && <span>{`${name} ·`}</span>}{" "}
    <span>{phone === null ? "Telefonu yazılmamış" : formatPhone(phone)}</span>
  </small>
);

/** The ready texts for a call: what its reason fills first, then the one that names no reason. */
const asksOf = ({ kind, detail }: Followup) => {
  // "Kontrol günü 25.12.2026", "Rapor · 25.12.2026": the day of the reason closes it.
  const [, before = "", tarih = ""] =
    /^(.*?)(?: · | )(\d{2}\.\d{2}\.\d{4})$/u.exec(detail) ?? [];
  return [
    ...(tarih !== "" && kind === "control"
      ? [{ kind: "followup", values: { tarih } }]
      : []),
    ...(tarih !== "" && kind === "document_expiry"
      ? [{ kind: "documentExpiry", values: { belge: before, tarih } }]
      : []),
    { kind: "call", values: {} },
  ];
};

/** Takip ekle: somebody to call for a reason of one's own. */
const AddDialog = ({
  onClose,
  onDone,
}: {
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { call, term } = useEngine();
  const [client, setClient] = useState<Named | null>(null);
  const [staff, setStaff] = useState<Named | null>(null);
  const [detail, setDetail] = useState("");
  const [dueOn, setDueOn] = useState(todayIso());
  const save = useSave(["client", "detail", "dueOn"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title="Takip ekle"
      submitLabel="Takibi ekle"
      isSubmitting={save.isSaving}
      isDirty={client !== null || detail !== ""}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(
          () =>
            call("followups.add", {
              client: client?.id,
              dueOn,
              detail,
              staff: staff?.id ?? null,
            }),
          [
            ...unfilled("client", client?.id ?? "", "Kimin aranacağını seçin."),
            ...unfilled("detail", detail, "Neden aranacağını yazın."),
            ...unfilled("dueOn", dueOn, "Günü yazın."),
          ]
        );
        if (!isDone) return;
        toast.success("Takip eklendi.");
        onDone();
      }}
      size="standard"
      testId="followup-add"
    >
      <FormGrid>
        <FormGridItem span={6}>
          <RecordChoice
            channel="party.dossier"
            label={term("client")}
            value={client}
            onChange={setClient}
            error={save.fieldError("client")}
            isRequired
          />
        </FormGridItem>
        <FormGridItem span={6}>
          <Field
            label="Aranacağı gün"
            isRequired
            error={save.fieldError("dueOn")}
          >
            {(props) => (
              <DateField
                {...props}
                min={todayIso()}
                value={dueOn}
                onChange={(event) => setDueOn(event.target.value)}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={12}>
          <Field
            label="Neden aranacak"
            isRequired
            error={save.fieldError("detail")}
          >
            {(props) => (
              <Input
                {...props}
                maxLength={200}
                value={detail}
                onChange={(event) => setDetail(event.target.value)}
              />
            )}
          </Field>
        </FormGridItem>
        <FormGridItem span={6}>
          <RecordChoice
            channel="staff.employee"
            label="Kim arayacak"
            filters={{ active: true }}
            value={staff}
            onChange={setStaff}
          />
        </FormGridItem>
      </FormGrid>
    </WriteFormDialog>
  );
};

/** Ertele: the same call on another day. */
const PostponeDialog = ({
  row,
  onClose,
  onDone,
}: {
  readonly row: Followup;
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const [until, setUntil] = useState("");
  const save = useSave(["until"]);
  return (
    <WriteFormDialog
      isOpen
      onClose={onClose}
      title={`Ertele · ${row.name}`}
      submitLabel="Ertele"
      isSubmitting={save.isSaving}
      isDirty={until !== ""}
      error={save.error}
      onSubmit={async () => {
        const isDone = await save.run(
          () =>
            call("followups.postpone", {
              id: row.id,
              version: row.version,
              until,
            }),
          unfilled("until", until, "Hangi gün aranacağını yazın.")
        );
        if (!isDone) return;
        toast.success(`${formatDay(until)} günü aranacak.`);
        onDone();
      }}
      size="compact"
      testId="followup-postpone"
    >
      <Field label="Aranacağı gün" isRequired error={save.fieldError("until")}>
        {(props) => (
          <DateField
            {...props}
            min={todayIso()}
            value={until}
            onChange={(event) => setUntil(event.target.value)}
          />
        )}
      </Field>
    </WriteFormDialog>
  );
};

/** Takip: whom to call and why, what came of it, and the rules that find them. */
const FollowupsPage = ({
  tab = "all",
}: {
  readonly tab?: FollowupsTab;
}): ReactElement => {
  const { call, lower, profile, term } = useEngine();
  const navigation = useNavigation<Route>();
  const open = useOpen();
  const isReadOnly = useReadOnly() !== null;
  const [view, setView] = useTabState<View>("view", "due");
  const [round, setRound] = useState(0);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const close = (): void => setDialog(null);
  const changed = (): void => {
    close();
    setRound((now) => now + 1);
  };
  const people = useLoad(
    () =>
      readAll<Row & Named>(call, "staff.employee:list", {
        filters: { active: true },
      }),
    []
  );
  const callers = (people.data ?? []).map(({ id, name }) => ({
    value: id,
    label: name,
  }));
  /** A cell of a row, by the act its menu has. */
  const written = async (
    { id, version }: Followup,
    channel: string,
    what: object
  ): Promise<string | null> => {
    try {
      await call(channel, { id, version, ...what });
      changed();
      return null;
    } catch (cause) {
      return sayError(cause);
    }
  };
  const moreOf = (row: Followup): MenuItem[] => [
    ...(profile.isModuleOn("calendar")
      ? [
          {
            id: "book",
            label: "Randevu ver",
            onSelect: () => setDialog({ kind: "book", row }),
          },
        ]
      : []),
    {
      id: "postpone",
      label: "Ertele",
      onSelect: () => setDialog({ kind: "postpone", row }),
    },
    {
      id: "close",
      label: "Aramadan kapat",
      onSelect: () =>
        act(async () => {
          await call("followups.close", { id: row.id, version: row.version });
          toast.success("Takip kapatıldı.");
          changed();
        }),
    },
  ];
  const actions = (row: Followup): ReactElement | null =>
    view === "done" ? (
      row.status === "booked" ? null : (
        <RowButton
          label="Yeniden aç"
          onClick={() =>
            act(async () => {
              await call("followups.reopen", {
                id: row.id,
                version: row.version,
              });
              toast.success("Yeniden aranacaklar arasında.");
              changed();
            })
          }
        />
      )
    ) : (
      <span className="hd-practice-actions">
        <RowButton
          label="Mesaj yaz"
          isWrite={false}
          onClick={() => setDialog({ kind: "message", row })}
        />
        <RowButton
          label="Sonuç yaz"
          onClick={() => setDialog({ kind: "result", row })}
        />
        {!isReadOnly && (
          // The row's own press opens the file.
          <span
            onClick={(event) => event.stopPropagation()}
            role="presentation"
          >
            <Menu
              label="Diğer işlemler"
              align="end"
              items={moreOf(row)}
              trigger={
                <IconButton
                  icon={<ThreeDots aria-hidden="true" />}
                  label={`Diğer işlemler, ${row.name}`}
                  size="sm"
                />
              }
            />
          </span>
        )}
      </span>
    );
  const list = (id: string, label: string, kinds: readonly string[]) =>
    listTab<Followup>({
      id,
      label,
      source: { channel: "followups.list", input: { kinds, view } },
      noun: "arama",
      empty:
        id === "all"
          ? EMPTY[view]
          : `${label} için ${EMPTY[view].toLocaleLowerCase("tr")}`,
      placeholder:
        profile.clients === "animals"
          ? `${term("client")}, ${lower("owner")} ya da telefon`
          : "Ad ya da telefon",
      add: {
        label: "Takip ekle",
        isNew: true,
        onClick: () => setDialog({ kind: "add" }),
      },
      columns: [
        {
          key: "name",
          label: term("client"),
          isAlwaysVisible: true,
          render: (row) => (
            <>
              <Reference text={row.name} onOpen={open("client", row.client)} />
              <Called to={row.recipient} />
            </>
          ),
        },
        {
          key: "why",
          label: "Neden",
          isAlwaysVisible: true,
          render: ({ detail, kindLabel }) =>
            // A tab of one kind has said it.
            kinds.length === 1 || detail === "" ? (
              <span className="hd-practice-why">{detail || kindLabel}</span>
            ) : (
              <>
                {kindLabel}
                <small className="hd-practice-sub hd-practice-why">
                  {detail}
                </small>
              </>
            ),
        },
        {
          key: "day",
          label: "Gün",
          render: (row) => formatDay(row.nextOn),
          edit: dateCell<Followup>({
            value: (row) => row.nextOn,
            min: todayIso(),
            canEdit: () => view !== "done",
            onSave: (row, until) =>
              until === null
                ? "Hangi gün aranacağını yazın."
                : written(row, "followups.postpone", { until }),
          }),
        },
        {
          key: "staff",
          label: "Arayacak",
          render: (row) => row.staffName ?? "–",
          edit: selectCell<Followup, string>({
            options: (row) => [
              { value: NOBODY, label: "Kimse" },
              ...callers,
              // One who left is offered to nobody else, but stays named.
              ...(row.staff === null ||
              callers.some(({ value }) => value === row.staff)
                ? []
                : [{ value: row.staff, label: row.staffName ?? "" }]),
            ],
            value: (row) => row.staff ?? NOBODY,
            canEdit: () => view !== "done",
            onSave: (row, staff) =>
              written(row, "followups.assign", {
                staff: staff === NOBODY ? null : staff,
              }),
          }),
        },
        {
          key: "status",
          label: "Durum",
          render: (row) => (
            <StatusBadge tone={FOLLOWUP_STATUS_TONES[row.status]}>
              {labelOf(FOLLOWUP_STATUSES, row.status)}
            </StatusBadge>
          ),
        },
        ...(view === "done"
          ? [
              {
                key: "note",
                label: "Not",
                render: (row: Followup) => row.note || "–",
              },
            ]
          : []),
        {
          ...rowActions,
          render: actions,
        },
      ],
      onOpen: ({ client }) =>
        navigation.navigate({ view: "client", id: client }),
    });
  const rules: PanelTab = {
    id: "rules",
    label: "Kurallar",
    panel: (
      <RecordListSettings<Row & Named>
        record="followup_rule"
        label={term("followupRule.plural")}
        addLabel="Yeni takip kuralı"
        emptyMessage="Henüz takip kuralı yok."
        columns={
          [nameColumn(), text("when", "Ne zaman aranır"), inUse] as never
        }
        onChanged={changed}
      />
    ),
  };
  return (
    <>
      <ListScreen
        title={term("page.followups")}
        testId="followups"
        activeId={tab}
        routeOf={(id) => ({ view: "followups", tab: id as FollowupsTab })}
        // A list of another view is another list.
        revision={
          round * VIEWS.length + VIEWS.findIndex(({ value }) => value === view)
        }
        {...(tab === "rules"
          ? {}
          : {
              actions: (
                <Select<View>
                  id="followup-view"
                  label="Hangi aramalar"
                  options={[...VIEWS]}
                  value={view}
                  onChange={setView}
                />
              ),
            })}
        tabs={[
          // Whoever is to be called stands on the first tab, whatever the reason.
          list("all", "Tümü", []),
          ...profile.followups.map(({ id, label }) =>
            list(`sector:${id}`, label, [id])
          ),
          ...FOLLOWUP_TABS.filter(({ kinds }) =>
            kinds.some((kind) => isFollowupKindOf(profile, kind))
          ).map(({ id, label, kinds }) => list(id, profile.text(label), kinds)),
          rules,
        ]}
      />
      {dialog === null ? null : dialog.kind === "add" ? (
        <AddDialog onClose={close} onDone={changed} />
      ) : dialog.kind === "postpone" ? (
        <PostponeDialog row={dialog.row} onClose={close} onDone={changed} />
      ) : dialog.kind === "message" ? (
        <Message
          to={{ ...dialog.row.recipient, asks: asksOf(dialog.row) }}
          onClose={close}
        />
      ) : dialog.kind === "book" ? (
        <BookingFor row={dialog.row} onClose={close} onBooked={changed} />
      ) : (
        <FollowupResultDialog
          isOpen
          name={dialog.row.name}
          // An appointment is written by giving it ("Randevu ver").
          outcomes={["reached", "unreachable", "declined"]}
          onClose={close}
          onSave={async (result: FollowupResult) => {
            await call("followups.result", {
              id: dialog.row.id,
              version: dialog.row.version,
              ...result,
            });
            toast.success("Sonuç yazıldı.");
            changed();
          }}
        />
      )}
    </>
  );
};

/** Randevu ver: for the service the call is about, when it is about one. */
const BookingFor = ({
  row,
  onClose,
  onBooked,
}: {
  readonly row: Followup;
  readonly onClose: () => void;
  readonly onBooked: () => void;
}): ReactElement => {
  return (
    <BookingDialog
      ask={{
        client: { id: row.client, name: row.name },
        followup: row.id,
        staff: row.staff,
        service: row.service,
      }}
      onClose={onClose}
      onBooked={onBooked}
    />
  );
};

export { FollowupsPage };
