import assert from "node:assert/strict";
import test from "node:test";

import {
  canViewEmployeeCompensation,
  hideEmployeeCompensation,
  isStaffOnly,
} from "./employee-compensation-permissions";

const withRoles = (...codes: string[]) => ({
  roles: codes.map((code) => ({ role: { code } })),
});

test("only ADMIN, HR and FINANCE can read employee compensation", () => {
  assert.equal(isStaffOnly(withRoles("STAFF")), true);
  assert.equal(isStaffOnly(withRoles()), true);
  for (const code of ["ADMIN", "HR", "FINANCE"]) {
    assert.equal(canViewEmployeeCompensation(withRoles(code)), true);
    assert.equal(canViewEmployeeCompensation(withRoles("STAFF", code)), true);
  }
  assert.equal(canViewEmployeeCompensation(withRoles("PROJECT_MANAGER")), false);
  assert.equal(canViewEmployeeCompensation(withRoles("STAFF")), false);
  assert.equal(canViewEmployeeCompensation(withRoles()), false);
  assert.equal(canViewEmployeeCompensation(withRoles("PROJECT_MANAGER", "HR")), true);
});

test("nested employee pay and member cost snapshots do not reach STAFF", () => {
  const payload = {
    id: "project-1",
    totalLaborCost: 1000,
    members: [{
      id: "member-1",
      laborCostSnapshot: 500,
      rentCostSnapshot: 100,
      employee: {
        id: "employee-1",
        name: "Example",
        salary: 100,
        socialSecurity: 10,
        providentFund: 5,
        workstationCost: 2,
        utilityCost: 1,
        bankAccountNumber: "sensitive",
        compensationHistories: [{ salary: 80 }],
      },
    }],
  };

  const filtered = hideEmployeeCompensation(payload);
  assert.deepEqual(filtered, {
    id: "project-1",
    totalLaborCost: 1000,
    members: [{ id: "member-1", employee: { id: "employee-1", name: "Example" } }],
  });
  assert.equal(payload.members[0].employee.salary, 100);
});

test("project manager sees project totals without personal cost fields", () => {
  const payload = {
    latestCostEstimation: {
      totalLaborCost: 1000,
      totalRentCost: 50,
      members: [{ employeeId: "e1", laborCostSnapshot: 1000, rentCostSnapshot: 50 }],
    },
    actualWorkEntries: [{ employee: { id: "e1", salary: 900, compensationHistories: [{ salary: 800 }] } }],
  };
  assert.equal(canViewEmployeeCompensation(withRoles("PROJECT_MANAGER")), false);
  assert.deepEqual(hideEmployeeCompensation(payload), {
    latestCostEstimation: {
      totalLaborCost: 1000,
      totalRentCost: 50,
      members: [{ employeeId: "e1" }],
    },
    actualWorkEntries: [{ employee: { id: "e1" } }],
  });
});
