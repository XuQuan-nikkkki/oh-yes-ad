import { create } from "zustand";
import { useEmployeesStore } from "@/stores/employeesStore";
import { useProjectsStore } from "@/stores/projectsStore";

const clearAccountData = () => {
  useEmployeesStore.getState().clearEmployeesCache();
  useProjectsStore.getState().clearProjectsCache();
};

let authRequestGeneration = 0;
let pendingAuthRequest: Promise<CurrentUser | null> | null = null;

export type CurrentUser = {
  id: string;
  name: string;
  fullName?: string | null;
  phone?: string | null;
  roles?: Array<{
    role?: {
      code?: string | null;
    } | null;
  }> | null;
};

type AuthStore = {
  currentUser: CurrentUser | null;
  loading: boolean;
  loaded: boolean;
  fetchMe: (force?: boolean) => Promise<CurrentUser | null>;
  setCurrentUser: (user: CurrentUser | null) => void;
  clearCurrentUser: () => void;
};

export const getRoleCodesFromUser = (user: CurrentUser | null) =>
  (user?.roles ?? [])
    .map((item) => item?.role?.code)
    .filter((code): code is string => Boolean(code));

export const useAuthStore = create<AuthStore>((set, get) => ({
  currentUser: null,
  loading: false,
  loaded: false,
  fetchMe: (force = false) => {
    if (pendingAuthRequest) return pendingAuthRequest;
    if (get().loaded && !force) return Promise.resolve(get().currentUser);

    const requestGeneration = ++authRequestGeneration;
    set({ loading: true });
    const request = (async () => {
      try {
        const res = await fetch("/api/auth/me", { cache: "no-store" });
        if (requestGeneration !== authRequestGeneration) return get().currentUser;
        if (!res.ok) {
          clearAccountData();
          set({ currentUser: null, loading: false, loaded: true });
          return null;
        }
        const data = (await res.json()) as CurrentUser;
        if (requestGeneration !== authRequestGeneration) return get().currentUser;
        const previousUser = get().currentUser;
        if (previousUser &&
            (previousUser.id !== data.id ||
             JSON.stringify(previousUser.roles) !== JSON.stringify(data.roles))) {
          clearAccountData();
        }
        set({ currentUser: data, loading: false, loaded: true });
        return data;
      } catch {
        if (requestGeneration !== authRequestGeneration) return get().currentUser;
        clearAccountData();
        set({ currentUser: null, loading: false, loaded: true });
        return null;
      }
    })();
    pendingAuthRequest = request;
    void request.finally(() => {
      if (pendingAuthRequest === request) pendingAuthRequest = null;
    });
    return request;
  },
  setCurrentUser: (user) => {
    authRequestGeneration += 1;
    clearAccountData();
    set({ currentUser: user, loaded: true });
  },
  clearCurrentUser: () => {
    authRequestGeneration += 1;
    clearAccountData();
    set({ currentUser: null, loaded: true, loading: false });
  },
}));

