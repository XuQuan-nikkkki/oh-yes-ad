import assert from "node:assert/strict";
import test from "node:test";

import {
  canManageEmployeeCompensationByRoles,
  canManageEmployeeRolesByRoles,
} from "./role-permissions";

const withRoles = (...codes: string[]) => ({
  roles: codes.map((code) => ({ role: { code } })),
});

test("employee compensation and role writes require authorized roles", () => {
  for (const code of ["PROJECT_MANAGER", "STAFF"]) {
    assert.equal(canManageEmployeeCompensationByRoles(withRoles(code)), false);
    assert.equal(canManageEmployeeRolesByRoles(withRoles(code)), false);
  }
  assert.equal(canManageEmployeeCompensationByRoles(withRoles()), false);
  assert.equal(canManageEmployeeRolesByRoles(withRoles()), false);

  for (const code of ["ADMIN", "HR"]) {
    assert.equal(canManageEmployeeCompensationByRoles(withRoles(code)), true);
    assert.equal(canManageEmployeeRolesByRoles(withRoles(code)), true);
  }
  assert.equal(canManageEmployeeCompensationByRoles(withRoles("FINANCE")), true);
  assert.equal(canManageEmployeeRolesByRoles(withRoles("FINANCE")), false);
  assert.equal(canManageEmployeeCompensationByRoles(withRoles("PROJECT_MANAGER", "HR")), true);
  assert.equal(canManageEmployeeRolesByRoles(withRoles("PROJECT_MANAGER", "HR")), true);
});
