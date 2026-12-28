/** Takes off what step 9 keeps of a discount on a whole work, as a file of before had it. */
const WITHOUT_DISCOUNTS = (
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
    ([table, column]) => `ALTER TABLE practice_${table} DROP COLUMN ${column};`
  )
  .join("\n");

export { WITHOUT_DISCOUNTS };
