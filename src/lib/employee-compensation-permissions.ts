import { extractRoleCodes } from "@/lib/role-permissions";

type RoleHolder = Parameters<typeof extractRoleCodes>[0];

export const isStaffOnly = (employee: RoleHolder) => {
  const codes = extractRoleCodes(employee);
  return codes.length === 0 || codes.every((code) => code === "STAFF");
};

export const canViewEmployeeCompensation = (employee: RoleHolder) =>
  extractRoleCodes(employee).some((code) =>
    ["ADMIN", "HR", "FINANCE"].includes(code),
  );

const compensationKeys = new Set([
  "salary",
  "socialSecurity",
  "providentFund",
  "workstationCost",
  "utilityCost",
  "compensationHistories",
  "laborCostSnapshot",
  "rentCostSnapshot",
  "bankAccountNumber",
  "bankName",
  "bankBranch",
]);

// Preserve Date and Prisma Decimal objects while walking nested API payloads.
export const hideEmployeeCompensation = <T>(value: T): T => {
  if (Array.isArray(value)) {
    return value.map(hideEmployeeCompensation) as T;
  }
  if (!value || typeof value !== "object" || Object.getPrototypeOf(value) !== Object.prototype) {
    return value;
  }
  return Object.fromEntries(
    Object.entries(value).filter(([key]) => !compensationKeys.has(key)).map(
      ([key, nested]) => [key, hideEmployeeCompensation(nested)],
    ),
  ) as T;
};
