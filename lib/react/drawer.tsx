import { PatternState, WriteButton } from "@handijitcom/app-kit/react";
import type { FormRead } from "@handijitcom/app-kit/react";
import type { Load } from "@handijitcom/app-kit/program-react";
import {
  Drawer,
  FormGrid,
  FormGridItem,
  ReadOnlyValue,
  UIVariant,
} from "@handijitcom/ui";
import type { ReactElement, ReactNode } from "react";

type Fact = {
  readonly label: string;
  readonly value: ReactNode;
  /** The value names another record: its page. */
  readonly onOpen?: (() => void) | undefined;
  readonly isWide?: boolean;
};

/** What is known of something, two to a row; a fact that is not there is left out. */
const Facts = ({
  facts,
}: {
  readonly facts: readonly (Fact | null)[];
}): ReactElement => (
  <FormGrid>
    {facts.map((fact) =>
      fact === null ? null : (
        <FormGridItem key={fact.label} span={fact.isWide === true ? 12 : 6}>
          <ReadOnlyValue
            label={fact.label}
            value={fact.value}
            {...(fact.onOpen === undefined ? {} : { onOpen: fact.onOpen })}
          />
        </FormGridItem>
      )
    )}
  </FormGrid>
);

type DrawerAct = {
  readonly label: string;
  /** The promise of its work: the button is at work until then. */
  readonly onClick: () => void | Promise<void>;
  /** Default true; a printout or a way to a page writes nothing. */
  readonly isWrite?: boolean;
  readonly isDanger?: boolean;
};

const ActButton = ({
  act: { label, onClick, isWrite = true, isDanger = false },
  load,
  isPrimary = false,
}: {
  readonly act: DrawerAct;
  readonly load: FormRead;
  readonly isPrimary?: boolean;
}): ReactElement => (
  <WriteButton
    type="button"
    isWrite={isWrite}
    // An act stands on what the drawer shows: after a write it waits for what came of it.
    {...(isWrite ? { reads: [load] } : {})}
    variant={
      isPrimary
        ? UIVariant.PRIMARY
        : isDanger
          ? UIVariant.DANGER
          : UIVariant.SECONDARY
    }
    onClick={onClick}
  >
    {label}
  </WriteButton>
);

/** A list's row opened beside it: what it is, its next step in the foot, its other acts under it. */
const DetailDrawer = <Detail,>({
  title,
  load,
  onClose,
  primary,
  acts = [],
  children,
  testId,
}: {
  readonly title: string;
  readonly load: Load<Detail>;
  readonly onClose: () => void;
  readonly primary?: DrawerAct | undefined;
  readonly acts?: readonly DrawerAct[];
  readonly children: (detail: Detail) => ReactNode;
  readonly testId: string;
}): ReactElement => (
  <Drawer
    isOpen
    onClose={onClose}
    title={title}
    testId={testId}
    {...(primary === undefined || load.data === null
      ? {}
      : {
          footer: (
            <div className="hd-practice-actions hd-practice-actions--end">
              <ActButton act={primary} load={load} isPrimary />
            </div>
          ),
        })}
  >
    <PatternState
      isLoading={load.data === null && load.error === null}
      error={load.error}
      onRetry={load.reload}
    >
      {load.data === null ? null : (
        <div className="hd-practice-stack">
          {children(load.data)}
          {acts.length > 0 && (
            <div className="hd-practice-actions">
              {acts.map((each) => (
                <ActButton key={each.label} act={each} load={load} />
              ))}
            </div>
          )}
        </div>
      )}
    </PatternState>
  </Drawer>
);

export type { DrawerAct, Fact };
export { DetailDrawer, Facts };
