import { formatDateTime, formatDay } from "@handijitcom/app-kit";
import {
  ListCount,
  RecordListSettings,
  useLoad,
  useMoreList,
  useSettingsForm,
} from "@handijitcom/app-kit/program-react";
import type { MoreList } from "@handijitcom/app-kit/program-react";
import {
  ListPage,
  PatternState,
  RulesPanel,
  TableCard,
  useNavigation,
  WriteButton,
} from "@handijitcom/app-kit/react";
import {
  DISPOSAL_METHODS,
  DISPOSAL_SUBJECTS,
  RETENTION_UNITS,
} from "@handijitcom/engine-practice-management";
import {
  Alert,
  Checkbox,
  ConfirmDialog,
  DataTable,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { closed } from "../cells";
import { useForgetTabs } from "../forgotten";
import { act, labelOf, useEngine } from "../kit";
import type { Row } from "../kit";
import type { PrivacyTab, Route } from "../routes";
import { ConsentTexts } from "./consent-texts";
import { codeOf } from "./DisposalPage";

type Status = {
  readonly lastRunAt: string | null;
  readonly nextDueBy: string | null;
  readonly overdue: boolean;
  readonly dueCount: number;
  readonly unfinished: number;
  readonly hasRule: boolean;
};
/** A record whose period is over (`retention.due.list`). */
type Due = {
  readonly subject: string;
  readonly id: string;
  readonly name?: string;
  readonly file_no?: string | null;
  readonly client?: string | null;
  readonly dueOn: string;
};
type RunRow = {
  readonly id: string;
  readonly reason: "request" | "retention";
  readonly startedAt: string;
  readonly finishedAt: string | null;
  readonly counts: Readonly<Record<string, number>>;
};

/** The label of a kind of record the retention rules are about. */
const useSubjects = (): ((subject: unknown) => string) => {
  const { profile } = useEngine();
  return (subject) =>
    profile.text(
      DISPOSAL_SUBJECTS.find(({ value }) => value === subject)?.label ?? ""
    );
};

/** KVKK › Süresi dolanlar: whose period is over, ticked and destroyed. */
const DueList = ({
  list,
  nextDueBy,
}: {
  readonly list: MoreList<Due>;
  readonly nextDueBy: string | null;
}): ReactElement => {
  const { call } = useEngine();
  const navigation = useNavigation<Route>();
  const forget = useForgetTabs();
  const subjectOf = useSubjects();
  const [chosen, setChosen] = useState<readonly string[]>([]);
  const [isAsking, setAsking] = useState(false);
  const due = list.data?.rows ?? [];
  const picked = due.filter(({ id }) => chosen.includes(id));
  return (
    <>
      <TableCard
        toolbar={
          <WriteButton
            type="button"
            variant={UIVariant.SECONDARY}
            disabled={picked.length === 0}
            onClick={() => setAsking(true)}
          >
            Seçilenleri imha et
          </WriteButton>
        }
        footer={
          <>
            {list.more !== undefined && <ListCount list={list} />}
            {nextDueBy === null
              ? "Süre son gelişten, hiç gelmediyse dosyanın açıldığı günden işler."
              : `Sıradaki dönemsel imha en geç ${formatDay(nextDueBy)} günü yapılır.`}
          </>
        }
      >
        <DataTable<Due>
          label="Süresi dolanlar"
          rows={[...due]}
          getRowKey={(row) => row.id}
          emptyMessage="Süresi dolan kayıt yok."
          columns={closed("computed", [
            {
              key: "name",
              label: "Ad",
              isAlwaysVisible: true,
              render: (row) => (
                <Checkbox
                  label={row.name ?? codeOf(row.id)}
                  checked={chosen.includes(row.id)}
                  onChange={(event) =>
                    setChosen(
                      event.target.checked
                        ? [...chosen, row.id]
                        : chosen.filter((each) => each !== row.id)
                    )
                  }
                />
              ),
            },
            {
              key: "subject",
              label: "Kayıt",
              render: (row) => subjectOf(row.subject),
            },
            {
              key: "due",
              label: "Süresi doldu",
              render: (row) => formatDay(row.dueOn),
            },
          ])}
        />
      </TableCard>
      {isAsking && (
        <ConfirmDialog
          isOpen
          variant="destructive"
          title={`${String(picked.length)} kayıt imha edilsin mi?`}
          description="Geri alınmaz. Borç ya da ödemesi olan kayıt silinmez; adı ve kişisel bilgileri kaldırılır, rakamlar kalır."
          confirmLabel="İmha et"
          onClose={() => setAsking(false)}
          onConfirm={() =>
            act(async () => {
              const { run } = await call<{ run: string }>("retention.dispose", {
                items: picked.map(({ subject, id }) => ({ subject, id })),
                reason: "retention",
              });
              setAsking(false);
              setChosen([]);
              forget(picked.map(({ name }) => name));
              navigation.navigate({ view: "disposal", id: run });
            })
          }
        />
      )}
    </>
  );
};

/** KVKK › İmha tutanakları: every destruction done. */
const Disposals = ({
  list,
}: {
  readonly list: MoreList<RunRow>;
}): ReactElement => {
  const navigation = useNavigation<Route>();
  return (
    <TableCard
      {...(list.more === undefined
        ? {}
        : { footer: <ListCount list={list} /> })}
    >
      <DataTable<RunRow>
        label="İmha tutanakları"
        rows={[...(list.data?.rows ?? [])]}
        getRowKey={(row) => row.id}
        emptyMessage="Henüz imha yapılmadı."
        onRowActivate={(row) =>
          navigation.navigate({ view: "disposal", id: row.id })
        }
        columns={closed("log", [
          {
            key: "code",
            label: "Tutanak",
            isAlwaysVisible: true,
            render: (row) => codeOf(row.id),
          },
          {
            key: "at",
            label: "Tarih",
            render: (row) => formatDateTime(row.startedAt),
          },
          {
            key: "reason",
            label: "Neden",
            render: (row) =>
              row.reason === "request" ? "Kişinin isteği" : "Süre doldu",
          },
          {
            key: "count",
            label: "İmha edilen",
            isNumeric: true,
            render: (row) => String(row.counts["done"] ?? 0),
          },
        ])}
      />
    </TableCard>
  );
};

/** KVKK › Kurallar: the duty of secrecy and the practice's own retention periods. */
const PrivacyRules = ({
  onChanged,
}: {
  readonly onChanged: () => void;
}): ReactElement => {
  const { lower, term } = useEngine();
  const subjectOf = useSubjects();
  const { form, setForm, isDirty, isSaving, save } = useSettingsForm<{
    readonly isHealth: boolean;
  }>({
    keys: ["consent.healthProfession"],
    read: (values) => ({
      isHealth: values["consent.healthProfession"] === true,
    }),
    write: ({ isHealth }) => ({ "consent.healthProfession": isHealth }),
  });
  return (
    <>
      <RulesPanel
        sections={[
          {
            id: "secrecy",
            label: "Sır saklama yükümlülüğü",
            description:
              "İşaretli değilse sağlık verisi için açık rıza her dosyada istenir (KVKK madde 6/3).",
            content: (
              <Checkbox
                label="Çalışanlar sağlık mesleğindendir ve sır saklamakla yükümlüdür"
                checked={form?.isHealth ?? true}
                disabled={form === null}
                onChange={(event) =>
                  setForm({ isHealth: event.target.checked })
                }
              />
            ),
            onSave: save,
            isDirty,
            isSaving,
          },
        ]}
      />
      <Alert tone="info" variant="inline">
        Program hazır bir saklama süresi vermez. Süreyi ve dayanağını hukuk
        danışmanınıza sorup kendiniz yazın.
      </Alert>
      <RecordListSettings<Row>
        record="retention_rule"
        label={term("retentionRule.plural")}
        addLabel={`Yeni ${lower("retentionRule")}`}
        emptyMessage="Saklama kuralı yok; süresi dolan kayıt listelenmez."
        onChanged={onChanged}
        columns={[
          {
            key: "subject",
            label: "Kayıt",
            isAlwaysVisible: true,
            render: (row) => subjectOf(row["subject"]),
          },
          {
            key: "period",
            label: "Süre",
            render: (row) =>
              `${String(row["period"])} ${labelOf(RETENTION_UNITS, row["unit"]).toLocaleLowerCase("tr-TR")}`,
          },
          {
            key: "disposal_method",
            label: "Süre dolunca",
            render: (row) => labelOf(DISPOSAL_METHODS, row["disposal_method"]),
          },
          {
            key: "legal_basis",
            label: "Dayanağı",
            render: (row) => String(row["legal_basis"]),
          },
        ]}
      />
    </>
  );
};

/** KVKK: whose period is over, the destructions done, the wordings and the rules. */
const PrivacyPage = ({
  tab = "due",
}: {
  readonly tab?: PrivacyTab;
}): ReactElement => {
  const { call } = useEngine();
  const navigation = useNavigation<Route>();
  const load = useLoad(() => call<Status>("retention.status"), []);
  const due = useMoreList<Due>("retention.due.list");
  const runs = useMoreList<RunRow>("retention.runs");
  const lists = [load, due, runs];
  const reload = (): void => lists.forEach((list) => list.reload());
  const unfinished = load.data?.unfinished ?? 0;
  const read = (content: ReactElement): ReactElement => (
    <PatternState
      isLoading={lists.some(({ data }) => data === null)}
      error={lists.find(({ error }) => error !== null)?.error ?? null}
      onRetry={reload}
      skeletonRows={3}
    >
      {content}
    </PatternState>
  );
  const panels: Readonly<Record<PrivacyTab, ReactElement>> = {
    due: read(<DueList list={due} nextDueBy={load.data?.nextDueBy ?? null} />),
    disposals: read(<Disposals list={runs} />),
    texts: <ConsentTexts />,
    rules: <PrivacyRules onChanged={reload} />,
  };
  return (
    <ListPage
      title="KVKK"
      tabs={{
        items: [
          {
            id: "due",
            label: "Süresi dolanlar",
            count: load.data?.dueCount ?? null,
          },
          {
            id: "disposals",
            label: "İmha tutanakları",
            count: runs.data?.total ?? null,
          },
          { id: "texts", label: "Metinler" },
          { id: "rules", label: "Kurallar" },
        ],
        activeId: tab,
        onChange: (id) =>
          navigation.replace({ view: "privacy", tab: id as PrivacyTab }),
      }}
      panel={
        <>
          {unfinished > 0 && (
            <Alert tone="warning" title="Yarım kalan imha var">
              <WriteButton
                type="button"
                variant={UIVariant.SECONDARY}
                onClick={() =>
                  act(async () => {
                    await call("retention.resume");
                    reload();
                  })
                }
              >
                Kaldığı yerden sürdür
              </WriteButton>
            </Alert>
          )}
          {panels[tab]}
        </>
      }
      testId="privacy"
    />
  );
};

export { PrivacyPage };
