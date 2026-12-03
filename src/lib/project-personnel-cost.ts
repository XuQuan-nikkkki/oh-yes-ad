import type { WorkdayAdjustmentRange } from "@/types/workdayAdjustment";

type Amount = number | string | { toString(): string } | null | undefined;

type Compensation = {
  salary?: Amount;
  socialSecurity?: Amount;
  providentFund?: Amount;
  workstationCost?: Amount;
  utilityCost?: Amount;
};

type Employee = Compensation & {
  id: string;
  compensationHistories?: Array<Compensation & { effectiveDate: Date | string }>;
};

export type PersonnelCostEntry = {
  startDate: Date | string;
  endDate: Date | string;
  employee?: Employee | null;
};

const shanghaiDateParts = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Shanghai",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const dayKey = (value: Date | string) => {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  const parts = shanghaiDateParts.formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
};

const toAmount = (value: Amount) => {
  const number = Number(value ?? 0);
  return Number.isFinite(number) ? number : 0;
};

const hoursBetween = (start: Date | string, end: Date | string) =>
  Math.max((new Date(end).getTime() - new Date(start).getTime()) / 36e5, 0);

const monthlyWorkdays = (
  day: string,
  adjustments: WorkdayAdjustmentRange[],
  fallback: number,
) => {
  const [year, month] = day.split("-").map(Number);
  if (!year || !month) return fallback;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  let count = 0;
  for (let date = 1; date <= daysInMonth; date += 1) {
    // The existing browser calculation checks the UTC date of each Shanghai
    // midnight against the adjustment's UTC date.
    const current = new Date(Date.UTC(year, month - 1, date) - 8 * 36e5)
      .toISOString().slice(0, 10);
    const adjustment = adjustments.find((item) =>
      current >= new Date(item.startDate).toISOString().slice(0, 10) &&
      current <= new Date(item.endDate).toISOString().slice(0, 10),
    );
    const weekday = new Date(Date.UTC(year, month - 1, date)).getUTCDay();
    if (adjustment?.changeType === "上班" ||
        (!adjustment && weekday >= 1 && weekday <= 5)) count += 1;
  }
  return count > 0 ? count : fallback;
};

const compensationAtDate = (employee: Employee, date: Date | string) => {
  const targetDay = dayKey(date);
  const history = [...(employee.compensationHistories ?? [])]
    .filter((item) => dayKey(item.effectiveDate) <= targetDay)
    .sort((left, right) =>
      dayKey(right.effectiveDate).localeCompare(dayKey(left.effectiveDate)),
    )[0];
  return {
    labor:
      toAmount(history?.salary ?? employee.salary) +
      toAmount(history?.socialSecurity ?? employee.socialSecurity) +
      toAmount(history?.providentFund ?? employee.providentFund),
    rent:
      toAmount(history?.workstationCost ?? employee.workstationCost) +
      toAmount(history?.utilityCost ?? employee.utilityCost),
  };
};

export const calculateProjectPersonnelCost = (
  entries: PersonnelCostEntry[],
  adjustments: WorkdayAdjustmentRange[],
  monthlyWorkdayFallback: number,
) => {
  const groupedHours = new Map<string, number>();
  for (const entry of entries) {
    if (!entry.employee?.id) continue;
    const key = `${entry.employee.id}__${new Date(entry.startDate).toISOString().slice(0, 10)}`;
    groupedHours.set(key, (groupedHours.get(key) ?? 0) + hoursBetween(entry.startDate, entry.endDate));
  }

  const monthBases = new Map<string, number>();
  let laborCost = 0;
  let rentCost = 0;
  for (const entry of entries) {
    if (!entry.employee?.id) continue;
    const date = new Date(entry.startDate);
    if (!Number.isFinite(date.getTime())) continue;
    const day = dayKey(date);
    const month = day.slice(0, 7);
    let monthBase = monthBases.get(month);
    if (monthBase === undefined) {
      monthBase = monthlyWorkdays(day, adjustments, monthlyWorkdayFallback);
      monthBases.set(month, monthBase);
    }
    const hours = hoursBetween(entry.startDate, entry.endDate);
    const key = `${entry.employee.id}__${date.toISOString().slice(0, 10)}`;
    const totalHours = groupedHours.get(key) ?? hours;
    const workdays = hours === 0 ? 0 : totalHours > 7.5 ? hours / totalHours : hours / 7.5;
    const compensation = compensationAtDate(entry.employee, date);
    if (monthBase > 0) {
      laborCost += (compensation.labor / monthBase) * workdays;
      if (compensation.rent > 0) rentCost += (compensation.rent / monthBase) * workdays;
    }
  }
  return { laborCost, rentCost };
};
