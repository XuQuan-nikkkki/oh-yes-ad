import assert from "node:assert/strict";
import test from "node:test";

import { calculateProjectPersonnelCost } from "./project-personnel-cost";

test("project personnel totals follow work hours and effective compensation", () => {
  const employee = {
    id: "e1",
    salary: 23000,
    socialSecurity: 2300,
    providentFund: 230,
    workstationCost: 230,
    utilityCost: 23,
    compensationHistories: [{
      effectiveDate: "2026-12-02T00:00:00+08:00",
      salary: 46000,
      socialSecurity: 4600,
      providentFund: 460,
      workstationCost: 460,
      utilityCost: 46,
    }],
  };
  const result = calculateProjectPersonnelCost([
    {
      employee,
      startDate: "2026-12-01T09:00:00+08:00",
      endDate: "2026-12-01T16:30:00+08:00",
    },
    {
      employee,
      startDate: "2026-12-02T09:00:00+08:00",
      endDate: "2026-12-02T16:30:00+08:00",
    },
  ], [], 21.75);
  assert.equal(result.laborCost, 3330);
  assert.equal(result.rentCost, 33);
});
