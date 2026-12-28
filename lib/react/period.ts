import type { Period } from "@handijitcom/app-kit";

/** The ends that were chosen, as an operation reads them; one left out is open. */
const chosenDays = ({
  from,
  to,
}: Period): { readonly from?: string; readonly to?: string } => ({
  ...(from === null ? {} : { from }),
  ...(to === null ? {} : { to }),
});

export { chosenDays };
