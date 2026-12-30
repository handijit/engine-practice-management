import type { Load } from "@handijitcom/app-kit/program-react";

import { useEngine, useLoadOf, useOpen } from "./kit";
import type { Named } from "./kit";

/** Whose account it is (`party.account.holder`). */
type Holder = {
  readonly name: string;
  readonly isInstitution: boolean;
  /** A supplier or a laboratory: whom the practice pays. */
  readonly isSupplier: boolean;
  readonly files: readonly Named[];
  readonly page: {
    readonly view: "client" | "institution" | "owner";
    readonly id: string;
  } | null;
};

/** The holder of an account and the way to their page. */
const useHolder = (
  account: string | null,
  /** Closes the window its name is a link in (`useOpen`). */
  onLeave?: () => void
): {
  readonly holder: Holder | null;
  readonly onOpen: (() => void) | undefined;
  /** The read itself, for what is written over it. */
  readonly load: Load<Holder | null>;
} => {
  const { call } = useEngine();
  const open = useOpen(onLeave);
  const load = useLoadOf(
    (): Promise<Holder | null> =>
      account === null
        ? Promise.resolve(null)
        : call<Holder>("party.account.holder", { account }),
    account ?? ""
  );
  const { data } = load;
  return {
    holder: data,
    onOpen: data?.page == null ? undefined : open(data.page.view, data.page.id),
    load,
  };
};

export { useHolder };
