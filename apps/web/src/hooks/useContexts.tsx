import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Context, CreateContextInput, UpdateContextInput } from "@dms/shared";
import { api } from "../api/client";
import { useModules } from "../lib/modules";
import { queryKeys } from "../lib/query";

const STORAGE_KEY = "dms-active-context";

/** `all` = no filter; otherwise a context id. */
export type ActiveContextId = "all" | string;

function readStored(): ActiveContextId {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    if (!v || v === "all") return "all";
    return v;
  } catch {
    return "all";
  }
}

type ActiveContextValue = {
  contexts: Context[];
  contextsLoading: boolean;
  activeId: ActiveContextId;
  setActiveId: (id: ActiveContextId) => void;
  /** Pass to list APIs; undefined when showing all areas. */
  contextIdParam: string | undefined;
};

const ActiveContextCtx = createContext<ActiveContextValue | null>(null);

export function ActiveContextProvider({ children }: { children: ReactNode }) {
  const { isEnabled } = useModules();
  const areasEnabled = isEnabled("areas");
  const [activeId, setActiveIdState] = useState<ActiveContextId>(readStored);
  const contextsQuery = useQuery({
    queryKey: queryKeys.contexts,
    queryFn: () => api.contexts.list(),
  });

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) setActiveIdState(readStored());
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  useEffect(() => {
    if (activeId === "all") return;
    const rows = contextsQuery.data;
    if (!rows) return;
    if (!rows.some((c) => c.id === activeId)) {
      setActiveIdState("all");
      try {
        localStorage.setItem(STORAGE_KEY, "all");
      } catch {
        /* ignore */
      }
    }
  }, [activeId, contextsQuery.data]);

  const setActiveId = useCallback((id: ActiveContextId) => {
    setActiveIdState(id);
    try {
      localStorage.setItem(STORAGE_KEY, id);
    } catch {
      /* ignore */
    }
  }, []);

  const value = useMemo<ActiveContextValue>(
    () => ({
      contexts: contextsQuery.data ?? [],
      contextsLoading: contextsQuery.isLoading,
      activeId: areasEnabled ? activeId : "all",
      setActiveId,
      contextIdParam:
        areasEnabled && activeId !== "all" ? activeId : undefined,
    }),
    [
      contextsQuery.data,
      contextsQuery.isLoading,
      activeId,
      areasEnabled,
      setActiveId,
    ],
  );

  return (
    <ActiveContextCtx.Provider value={value}>{children}</ActiveContextCtx.Provider>
  );
}

export function useActiveContext(): ActiveContextValue {
  const ctx = useContext(ActiveContextCtx);
  if (!ctx) {
    throw new Error("useActiveContext must be used within ActiveContextProvider");
  }
  return ctx;
}

export function useContextsQuery(archived?: "all" | boolean) {
  return useQuery({
    queryKey: [...queryKeys.contexts, archived ?? false] as const,
    queryFn: () =>
      api.contexts.list(archived != null ? { archived } : undefined),
  });
}

export function useCreateContextMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateContextInput) => api.contexts.create(body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.contexts });
    },
  });
}

export function useUpdateContextMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateContextInput }) =>
      api.contexts.update(id, body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.contexts });
    },
  });
}

export function useRemoveContextMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.contexts.remove(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.contexts });
    },
  });
}
