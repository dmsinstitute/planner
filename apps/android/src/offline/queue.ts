import AsyncStorage from "@react-native-async-storage/async-storage";

const QUEUE_KEY = "dms_offline_queue";

export type OfflineOp = {
  id: string;
  method: "POST" | "PATCH" | "DELETE";
  path: string;
  body?: unknown;
  createdAt: string;
};

/** Stub: enqueue mutating API calls while offline; flush when back online. */
export async function enqueueOffline(op: Omit<OfflineOp, "id" | "createdAt">) {
  const raw = await AsyncStorage.getItem(QUEUE_KEY);
  const queue: OfflineOp[] = raw ? (JSON.parse(raw) as OfflineOp[]) : [];
  queue.push({
    ...op,
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    createdAt: new Date().toISOString(),
  });
  await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
  return queue.length;
}

export async function peekOfflineQueue(): Promise<OfflineOp[]> {
  const raw = await AsyncStorage.getItem(QUEUE_KEY);
  return raw ? (JSON.parse(raw) as OfflineOp[]) : [];
}

/** Stub flush — replace with real replay against API when online. */
export async function flushOfflineQueue(
  send: (op: OfflineOp) => Promise<void>,
): Promise<{ flushed: number; remaining: OfflineOp[] }> {
  const queue = await peekOfflineQueue();
  const remaining: OfflineOp[] = [];
  let flushed = 0;
  for (const op of queue) {
    try {
      await send(op);
      flushed += 1;
    } catch {
      remaining.push(op);
    }
  }
  await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(remaining));
  return { flushed, remaining };
}

export async function clearOfflineQueue() {
  await AsyncStorage.removeItem(QUEUE_KEY);
}
