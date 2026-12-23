import type { RecordTab } from "@handijitcom/app-kit/react";
import { Alert } from "@handijitcom/ui";
import type { ReactElement } from "react";

/**
 * A file's written warning (an allergy), word for word: whoever writes a medicine, a vaccine or an
 * operation reads it there. It is only shown; nothing is compared with it.
 */
const AlertNote = ({
  text,
}: {
  readonly text: string | null | undefined;
}): ReactElement | null =>
  text == null || text.trim() === "" ? null : (
    <Alert tone="danger" title="Alerji ve uyarı">
      {text}
    </Alert>
  );

/** A page's tabs with the warning at the top of each. */
const withAlertNote = (
  text: string | null | undefined,
  tabs: readonly RecordTab[]
): readonly RecordTab[] =>
  tabs.map((tab) => ({
    ...tab,
    content: (
      <>
        <AlertNote text={text} />
        {tab.content}
      </>
    ),
  }));

export { AlertNote, withAlertNote };
