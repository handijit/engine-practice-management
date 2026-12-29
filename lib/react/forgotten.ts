import { useNavigation, useOpenTabs } from "@handijitcom/app-kit/react";
import { useEffect, useRef } from "react";

import type { Route } from "./routes";

/**
 * Closes the open pages of whoever was destroyed: a tab is called after its person, and that name
 * may not stay on the screen. The page that asks for it goes on by itself.
 */
const useForgetTabs = (): ((
  names: readonly (string | null | undefined)[]
) => void) => {
  const { route } = useNavigation<Route>();
  const open = useOpenTabs<Route>();
  const latest = useRef(open);
  useEffect(() => {
    latest.current = open;
  }, [open]);
  return (names) => {
    const tabs = latest.current;
    const gone = names.flatMap((name) => name || []);
    for (const tab of tabs?.tabs ?? []) {
      const title = tabs?.titleOf(tab.id) ?? "";
      if (tab.route !== route && gone.some((name) => title.includes(name)))
        tabs?.close(tab.id);
    }
  };
};

export { useForgetTabs };
