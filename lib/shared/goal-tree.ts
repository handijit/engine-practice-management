type GoalRow = Readonly<Record<string, unknown>> & { readonly id: string };
/** A goal in its place: how many are above it, and whether it is made of others. */
type PlacedGoal<Goal> = {
  readonly goal: Goal;
  readonly depth: number;
  readonly isParent: boolean;
};

/** A plan's goals as they are read: each followed by those under it, in the order they came. */
const goalTree = <Goal extends GoalRow>(
  goals: readonly Goal[]
): readonly PlacedGoal<Goal>[] => {
  const under = (parent: string | null, depth: number): PlacedGoal<Goal>[] =>
    goals
      .filter((goal) => (goal["parent"] ?? null) === parent)
      .flatMap((goal) => {
        const below = under(goal.id, depth + 1);
        return [{ goal, depth, isParent: below.length > 0 }, ...below];
      });
  return under(null, 0);
};

export type { PlacedGoal };
export { goalTree };
