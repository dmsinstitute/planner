import AsyncStorage from "@react-native-async-storage/async-storage";

const USER_KEY = "dms_user_id";

/** Android emulator → host machine loopback. Override with EXPO_PUBLIC_API_URL. */
export const API_URL =
  process.env.EXPO_PUBLIC_API_URL ?? "http://10.0.2.2:8787";

export async function getUserId(): Promise<string | null> {
  return AsyncStorage.getItem(USER_KEY);
}

export async function setUserId(id: string) {
  await AsyncStorage.setItem(USER_KEY, id);
}

export async function clearUserId() {
  await AsyncStorage.removeItem(USER_KEY);
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  headers.set("Content-Type", "application/json");
  const uid = await getUserId();
  if (uid) headers.set("X-User-Id", uid);

  const res = await fetch(`${API_URL}${path}`, { ...init, headers });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(
      typeof err === "object" && err && "error" in err
        ? String((err as { error: string }).error)
        : res.statusText,
    );
  }
  return res.json() as Promise<T>;
}

export type User = { id: string; email?: string; displayName?: string };
export type Task = {
  id: string;
  title: string;
  status?: string;
  estimateMinutes?: number | null;
};
export type Project = {
  id: string;
  name: string;
  archivedAt?: string | null;
};
export type Note = {
  id: string;
  title: string;
  content?: string | null;
  contentFormat?: string;
};
export type PlanningBlock = {
  id: string;
  taskId: string;
  startTime?: string;
  endTime?: string;
  start?: string;
  end?: string;
};

export type Calendar = {
  id: string;
  name: string;
  isPlanning?: boolean;
};

export const api = {
  localLogin: () =>
    request<{ user: User; provider: string }>("/auth/local", {
      method: "POST",
    }),
  me: () => request<User>("/auth/me"),
  tasks: {
    list: () => request<Task[]>("/api/tasks"),
  },
  projects: {
    list: () => request<Project[]>("/api/projects"),
  },
  calendars: {
    list: () => request<Calendar[]>("/api/calendars"),
  },
  notes: {
    list: () => request<Note[]>("/api/notes"),
    create: (body: { title: string; content?: string }) =>
      request<Note>("/api/notes", {
        method: "POST",
        body: JSON.stringify(body),
      }),
  },
  planningBlocks: {
    list: (params?: { start?: string; end?: string }) => {
      const sp = new URLSearchParams();
      if (params?.start) sp.set("start", params.start);
      if (params?.end) sp.set("end", params.end);
      const qs = sp.toString();
      return request<PlanningBlock[]>(
        `/api/planning-blocks${qs ? `?${qs}` : ""}`,
      );
    },
    create: (body: {
      taskId: string;
      calendarId: string;
      startTime: string;
      endTime: string;
    }) =>
      request<PlanningBlock>("/api/planning-blocks", {
        method: "POST",
        body: JSON.stringify(body),
      }),
  },
};
