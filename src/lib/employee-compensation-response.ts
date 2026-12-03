import { requireAuthenticatedEmployee } from "@/lib/api-permissions";
import { canViewEmployeeCompensation, hideEmployeeCompensation } from "@/lib/employee-compensation-permissions";

export const employeeCompensationResponse = async (data: unknown) => {
  const { employee, response } = await requireAuthenticatedEmployee();
  if (response) return response;
  return Response.json(
    canViewEmployeeCompensation(employee) ? data : hideEmployeeCompensation(data),
  );
};
