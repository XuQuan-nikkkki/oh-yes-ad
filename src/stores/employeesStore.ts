import { create } from "zustand";

let employeesRequestGeneration = 0;

export type EmployeeListItem = {
  id: string;
  name: string;
  fullName?: string | null;
  phone?: string | null;
  employmentStatus?: string | null;
  employmentStatusOption?: { value?: string | null } | null;
  function?: string | null;
  functionOption?: { value?: string | null } | null;
  position?: string | null;
  positionOption?: { value?: string | null } | null;
  [key: string]: unknown;
};

type EmployeesStore = {
  employees: EmployeeListItem[];
  employeesFull: EmployeeListItem[];
  loading: boolean;
  loadingFull: boolean;
  loaded: boolean;
  loadedFull: boolean;
  fetchEmployees: (options?: { full?: boolean; force?: boolean }) => Promise<EmployeeListItem[]>;
  removeEmployee: (id: string) => void;
  clearEmployeesCache: () => void;
};

export const useEmployeesStore = create<EmployeesStore>((set, get) => ({
  employees: [],
  employeesFull: [],
  loading: false,
  loadingFull: false,
  loaded: false,
  loadedFull: false,
  fetchEmployees: async (options) => {
    const requestGeneration = employeesRequestGeneration;
    const full = Boolean(options?.full);
    const force = Boolean(options?.force);

    if (full) {
      if (get().loadingFull) return get().employeesFull;
      if (get().loadedFull && !force) return get().employeesFull;
      set({ loadingFull: true });
    } else {
      if (get().loading) return get().employees;
      if (get().loaded && !force) return get().employees;
      set({ loading: true });
    }

    try {
      const res = await fetch(full ? "/api/employees?list=full" : "/api/employees", {
        cache: "no-store",
      });
      const data = res.ok ? await res.json() : [];
      const rows = Array.isArray(data) ? data : [];
      if (requestGeneration !== employeesRequestGeneration) return [];
      if (full) {
        set({
          employeesFull: rows,
          loadingFull: false,
          loadedFull: true,
        });
      } else {
        set({
          employees: rows,
          loading: false,
          loaded: true,
        });
      }
      return rows;
    } catch {
      if (requestGeneration !== employeesRequestGeneration) return [];
      if (full) {
        set({ loadingFull: false });
      } else {
        set({ loading: false });
      }
      return [];
    }
  },
  removeEmployee: (id) => {
    if (!id) return;
    set((state) => ({
      employees: state.employees.filter((item) => item.id !== id),
      employeesFull: state.employeesFull.filter((item) => item.id !== id),
    }));
  },
  clearEmployeesCache: () => {
    employeesRequestGeneration += 1;
    set({
      employees: [],
      employeesFull: [],
      loading: false,
      loadingFull: false,
      loaded: false,
      loadedFull: false,
    });
  },
}));
