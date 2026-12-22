import { useLoad } from "@handijitcom/app-kit/program-react";

import { useEngine, useOpen } from "./kit";
import type { Named } from "./kit";

/** Whose account it is (`party.account.holder`). */
type Holder = {
  readonly name: string;
  readonly isInstitution: boolean;
  readonly files: readonly Named[];
  readonly page: {
    readonly view: "client" | "institution" | "owner";
    readonly id: string;
  } | null;
};

/** The holder of an account and the way to their page. */
const useHolder = (
  account: string | null
): {
  readonly holder: Holder | null;
  readonly onOpen: (() => void) | undefined;
} => {
  const { call } = useEngine();
  const open = useOpen();
  const { data } = useLoad(
    () =>
      account === null
        ? Promise.resolve(null)
        : call<Holder>("party.account.holder", { account }),
    [account]
  );
  return {
    holder: data,
    onOpen: data?.page == null ? undefined : open(data.page.view, data.page.id),
  };
};

export { useHolder };
