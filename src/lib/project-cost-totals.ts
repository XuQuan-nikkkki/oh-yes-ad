export const sumRentCostSnapshots = (
  members: Array<{ rentCostSnapshot?: unknown }> | null | undefined,
) =>
  Math.round(
    (members ?? []).reduce((sum, member) => {
      const amount = Number(member.rentCostSnapshot ?? 0);
      return sum + (Number.isFinite(amount) ? amount : 0);
    }, 0) * 100,
  ) / 100;
