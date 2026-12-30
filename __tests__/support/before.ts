/** Takes off what step 9 keeps of a discount on a whole work, and its index, as a file of before was. */
const WITHOUT_DISCOUNTS =
  (
    [
      ["encounter", "discount_json"],
      ["charge", "whole_discount"],
      ["charge", "whole_rate"],
      ["plan", "discount_rate"],
      ["plan", "discount_amount"],
      ["plan_item", "whole_discount"],
    ] as const
  )
    .map(
      ([table, column]) =>
        `ALTER TABLE practice_${table} DROP COLUMN ${column};`
    )
    .join("\n") +
  "DROP INDEX practice_item_due_idx; DROP TABLE practice_plan_item_decision_day;";

export { WITHOUT_DISCOUNTS };
