import { formatMoney } from "@handijitcom/tr";

/** An amount (kuruş) in a sentence, as the screens and the papers write it: "1.250,00 TL". */
const lira = (amount: number): string =>
  `${formatMoney(amount as Parameters<typeof formatMoney>[0], { symbol: false })} TL`;

export { lira };
