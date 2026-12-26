import {
  ListPage,
  useNavigation,
  useReadOnly,
} from "@handijitcom/app-kit/react";
import {
  CommissionPeriodsCard,
  CommissionPeriodWizard,
} from "@handijitcom/domain-commission/react";
import type { ReactElement } from "react";

import { Commissions } from "../commission";
import type { Route } from "../routes";

/** Hakediş: the months counted, the latest first; "Öde" on an approved one. */
const CommissionPage = (): ReactElement => {
  const navigation = useNavigation<Route>();
  return (
    <ListPage
      title="Hakediş"
      testId="commission"
      primaryAction={{
        label: "Ayın hakedişini hesapla",
        isWrite: true,
        onClick: () => navigation.navigate({ view: "commission-month" }),
      }}
      panel={
        <Commissions>
          <CommissionPeriodsCard
            onOpen={({ startsOn }) =>
              navigation.navigate({
                view: "commission-month",
                month: startsOn.slice(0, 7),
              })
            }
          />
        </Commissions>
      }
    />
  );
};

/** Ayın hakedişini hesapla: the month, each person's share and what it comes from, the approval. */
const CommissionMonthPage = ({
  month,
}: {
  readonly month?: string;
}): ReactElement => {
  const navigation = useNavigation<Route>();
  // A month is opened to be approved; one already counted can still be looked at.
  const isReadOnly = useReadOnly() !== null;
  return isReadOnly && month === undefined ? (
    <CommissionPage />
  ) : (
    <Commissions>
      <CommissionPeriodWizard
        {...(month === undefined ? {} : { month })}
        onClose={() => navigation.navigate({ view: "commission" })}
      />
    </Commissions>
  );
};

export { CommissionMonthPage, CommissionPage };
