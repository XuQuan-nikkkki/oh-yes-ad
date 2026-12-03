type EmployeeEmploymentStatus = {
  employmentStatusOption?: { value?: string | null } | null;
};

export const isDepartedEmployee = (employee: EmployeeEmploymentStatus) =>
  employee.employmentStatusOption?.value === "离职";
