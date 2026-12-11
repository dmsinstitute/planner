import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { StatusBar } from "expo-status-bar";
import {
  API_URL,
  api,
  clearUserId,
  getUserId,
  setUserId,
  type Note,
  type Task,
} from "./src/api/client";
import { peekOfflineQueue } from "./src/offline/queue";

/**
 * Android companion — not the Notes studio.
 * Phone jobs: glance tasks, schedule a block, quick-capture a note.
 * Rich notes / Excalidraw / knowledge live on iPad PWA (apps/web).
 */
type Screen = "login" | "today" | "capture" | "schedule";

const NAV: { id: Exclude<Screen, "login">; label: string }[] = [
  { id: "today", label: "Today" },
  { id: "capture", label: "Capture" },
  { id: "schedule", label: "Schedule" },
];

export default function App() {
  const [screen, setScreen] = useState<Screen>("login");
  const [booting, setBooting] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [notes, setNotes] = useState<Note[]>([]);
  const [queueLen, setQueueLen] = useState(0);

  const [taskId, setTaskId] = useState("");
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [startTime, setStartTime] = useState("09:00");
  const [endTime, setEndTime] = useState("11:00");
  const [scheduleMsg, setScheduleMsg] = useState<string | null>(null);

  const [noteTitle, setNoteTitle] = useState("");
  const [noteBody, setNoteBody] = useState("");
  const [captureMsg, setCaptureMsg] = useState<string | null>(null);

  const refreshQueue = useCallback(async () => {
    const q = await peekOfflineQueue();
    setQueueLen(q.length);
  }, []);

  useEffect(() => {
    void (async () => {
      try {
        const uid = await getUserId();
        if (uid) {
          await api.me();
          setScreen("today");
        }
      } catch {
        await clearUserId();
      } finally {
        await refreshQueue();
        setBooting(false);
      }
    })();
  }, [refreshQueue]);

  const loadTasks = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const list = await api.tasks.list();
      setTasks(list);
      if (!taskId && list[0]) setTaskId(list[0].id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load tasks");
    } finally {
      setBusy(false);
    }
  }, [taskId]);

  const loadNotes = useCallback(async () => {
    try {
      setNotes(await api.notes.list());
    } catch {
      /* non-fatal on Today */
    }
  }, []);

  useEffect(() => {
    if (screen === "today" || screen === "schedule") void loadTasks();
    if (screen === "today" || screen === "capture") void loadNotes();
  }, [screen, loadTasks, loadNotes]);

  async function onLocalLogin() {
    setBusy(true);
    setError(null);
    try {
      const { user } = await api.localLogin();
      await setUserId(user.id);
      setScreen("today");
    } catch (e) {
      setError(
        e instanceof Error
          ? `${e.message} (API ${API_URL})`
          : "Login failed",
      );
    } finally {
      setBusy(false);
    }
  }

  async function onLogout() {
    await clearUserId();
    setScreen("login");
    setTasks([]);
    setNotes([]);
  }

  async function onSchedule() {
    setScheduleMsg(null);
    setError(null);
    if (!taskId) {
      setError("Pick a task");
      return;
    }
    const start = new Date(`${date}T${startTime}:00`);
    const end = new Date(`${date}T${endTime}:00`);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      setError("Invalid date/time");
      return;
    }
    if (end <= start) {
      setError("End must be after start");
      return;
    }
    setBusy(true);
    try {
      const cals = await api.calendars.list();
      const planning =
        cals.find((c) => c.isPlanning) ?? cals[0];
      if (!planning) {
        setError("No calendar found — open web app once to seed calendars");
        return;
      }
      await api.planningBlocks.create({
        taskId,
        calendarId: planning.id,
        startTime: start.toISOString(),
        endTime: end.toISOString(),
      });
      setScheduleMsg("Block scheduled");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Schedule failed");
    } finally {
      setBusy(false);
    }
  }

  async function onCaptureNote() {
    setCaptureMsg(null);
    setError(null);
    if (!noteTitle.trim()) {
      setError("Title required");
      return;
    }
    setBusy(true);
    try {
      await api.notes.create({
        title: noteTitle.trim(),
        content: noteBody.trim(),
      });
      setNoteTitle("");
      setNoteBody("");
      setCaptureMsg("Saved — open on iPad for full Notes");
      await loadNotes();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save note");
    } finally {
      setBusy(false);
    }
  }

  if (booting) {
    return (
      <SafeAreaView style={styles.center}>
        <ActivityIndicator color="#60A5FA" />
        <StatusBar style="light" />
      </SafeAreaView>
    );
  }

  if (screen === "login") {
    return (
      <SafeAreaView style={styles.root}>
        <View style={styles.loginBox}>
          <Text style={styles.brand}>DMS Companion</Text>
          <Text style={styles.sub}>
            Phone shell for today&apos;s tasks, quick note capture, and
            scheduling. Rich Notes live on the iPad PWA.
          </Text>
          <Text style={styles.meta}>API: {API_URL}</Text>
          {error ? <Text style={styles.error}>{error}</Text> : null}
          <Pressable
            style={[styles.btn, busy && styles.btnDisabled]}
            disabled={busy}
            onPress={() => void onLocalLogin()}
          >
            <Text style={styles.btnText}>
              {busy ? "Signing in…" : "Local login"}
            </Text>
          </Pressable>
        </View>
        <StatusBar style="light" />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.root}>
      <View style={styles.header}>
        <View>
          <Text style={styles.brandSm}>DMS Companion</Text>
          <Text style={styles.meta}>
            {queueLen > 0 ? `Offline queue: ${queueLen}` : "Online"}
          </Text>
        </View>
        <Pressable onPress={() => void onLogout()}>
          <Text style={styles.link}>Sign out</Text>
        </Pressable>
      </View>

      <View style={styles.nav}>
        {NAV.map((item) => (
          <Pressable
            key={item.id}
            style={[styles.navItem, screen === item.id && styles.navActive]}
            onPress={() => setScreen(item.id)}
          >
            <Text
              style={[
                styles.navText,
                screen === item.id && styles.navTextActive,
              ]}
            >
              {item.label}
            </Text>
          </Pressable>
        ))}
      </View>

      {error ? <Text style={styles.errorPad}>{error}</Text> : null}

      <ScrollView contentContainerStyle={styles.body}>
        {busy ? <ActivityIndicator color="#60A5FA" /> : null}

        {screen === "today" && (
          <View style={styles.section}>
            <Text style={styles.h2}>Open tasks</Text>
            {tasks.length === 0 ? (
              <Text style={styles.muted}>No open tasks.</Text>
            ) : (
              tasks.slice(0, 20).map((t) => (
                <View key={t.id} style={styles.card}>
                  <Text style={styles.cardTitle}>{t.title}</Text>
                </View>
              ))
            )}
            <Text style={[styles.h2, { marginTop: 18 }]}>Recent notes</Text>
            <Text style={styles.muted}>
              Capture here; edit on iPad (Safari → Add to Home Screen).
            </Text>
            {notes.slice(0, 8).map((n) => (
              <View key={n.id} style={styles.card}>
                <Text style={styles.cardTitle}>{n.title}</Text>
                {n.content ? (
                  <Text style={styles.cardBody} numberOfLines={2}>
                    {n.content}
                  </Text>
                ) : null}
              </View>
            ))}
          </View>
        )}

        {screen === "capture" && (
          <View style={styles.section}>
            <Text style={styles.h2}>Quick note</Text>
            <Text style={styles.muted}>
              Title + a few lines. Folders, boards, and /define are on iPad.
            </Text>
            <TextInput
              style={styles.input}
              placeholder="Title"
              placeholderTextColor="#64748B"
              value={noteTitle}
              onChangeText={setNoteTitle}
            />
            <TextInput
              style={[styles.input, styles.textarea]}
              placeholder="Optional body"
              placeholderTextColor="#64748B"
              value={noteBody}
              onChangeText={setNoteBody}
              multiline
            />
            <Pressable
              style={[styles.btn, busy && styles.btnDisabled]}
              disabled={busy}
              onPress={() => void onCaptureNote()}
            >
              <Text style={styles.btnText}>Save note</Text>
            </Pressable>
            {captureMsg ? <Text style={styles.ok}>{captureMsg}</Text> : null}
          </View>
        )}

        {screen === "schedule" && (
          <View style={styles.section}>
            <Text style={styles.h2}>Schedule a block</Text>
            <Text style={styles.muted}>Task id</Text>
            <ScrollView horizontal style={styles.chipRow}>
              {tasks.map((t) => (
                <Pressable
                  key={t.id}
                  style={[
                    styles.chip,
                    taskId === t.id && styles.chipActive,
                  ]}
                  onPress={() => setTaskId(t.id)}
                >
                  <Text
                    style={[
                      styles.chipText,
                      taskId === t.id && styles.chipTextActive,
                    ]}
                  >
                    {t.title}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
            <Text style={styles.muted}>Date (YYYY-MM-DD)</Text>
            <TextInput
              style={styles.input}
              value={date}
              onChangeText={setDate}
              placeholderTextColor="#64748B"
            />
            <Text style={styles.muted}>Start / end (HH:MM)</Text>
            <View style={styles.row}>
              <TextInput
                style={[styles.input, styles.half]}
                value={startTime}
                onChangeText={setStartTime}
                placeholderTextColor="#64748B"
              />
              <TextInput
                style={[styles.input, styles.half]}
                value={endTime}
                onChangeText={setEndTime}
                placeholderTextColor="#64748B"
              />
            </View>
            <Pressable
              style={[styles.btn, busy && styles.btnDisabled]}
              disabled={busy}
              onPress={() => void onSchedule()}
            >
              <Text style={styles.btnText}>Schedule</Text>
            </Pressable>
            {scheduleMsg ? <Text style={styles.ok}>{scheduleMsg}</Text> : null}
          </View>
        )}
      </ScrollView>
      <StatusBar style="light" />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#030406" },
  center: {
    flex: 1,
    backgroundColor: "#030406",
    alignItems: "center",
    justifyContent: "center",
  },
  loginBox: { padding: 24, gap: 12 },
  brand: {
    color: "#EEF2F8",
    fontSize: 28,
    fontWeight: "700",
  },
  brandSm: { color: "#EEF2F8", fontSize: 18, fontWeight: "700" },
  sub: { color: "#7D8FA8", fontSize: 15, lineHeight: 22 },
  meta: { color: "#64748B", fontSize: 12 },
  header: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "rgba(90,150,230,0.2)",
  },
  link: { color: "#3B9FFF", fontWeight: "600" },
  nav: {
    flexDirection: "row",
    padding: 8,
    gap: 6,
  },
  navItem: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 8,
    backgroundColor: "rgba(10,14,22,0.9)",
    alignItems: "center",
  },
  navActive: { backgroundColor: "#0A1C35" },
  navText: { color: "#7D8FA8", fontWeight: "650", fontSize: 13 },
  navTextActive: { color: "#3B9FFF" },
  body: { padding: 16, paddingBottom: 40, gap: 8 },
  section: { gap: 10 },
  h2: { color: "#EEF2F8", fontSize: 18, fontWeight: "700", marginBottom: 4 },
  muted: { color: "#7D8FA8", fontSize: 13, marginBottom: 4 },
  card: {
    backgroundColor: "rgba(10,14,22,0.92)",
    borderRadius: 8,
    padding: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(90,150,230,0.14)",
    marginBottom: 8,
  },
  cardTitle: { color: "#EEF2F8", fontWeight: "650", fontSize: 15 },
  cardBody: { color: "#7D8FA8", marginTop: 4, fontSize: 13 },
  input: {
    backgroundColor: "rgba(10,14,22,0.92)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(90,150,230,0.24)",
    borderRadius: 8,
    color: "#EEF2F8",
    paddingHorizontal: 12,
    paddingVertical: 12,
    fontSize: 16,
    marginBottom: 8,
  },
  textarea: { minHeight: 120, textAlignVertical: "top" },
  row: { flexDirection: "row", gap: 8 },
  half: { flex: 1 },
  chipRow: { marginBottom: 10, maxHeight: 48 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 20,
    backgroundColor: "rgba(10,14,22,0.92)",
    marginRight: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(90,150,230,0.2)",
  },
  chipActive: { backgroundColor: "#0A1C35", borderColor: "#3B9FFF" },
  chipText: { color: "#7D8FA8", fontSize: 13 },
  chipTextActive: { color: "#3B9FFF", fontWeight: "650" },
  btn: {
    backgroundColor: "#3B9FFF",
    borderRadius: 8,
    paddingVertical: 14,
    alignItems: "center",
    marginTop: 4,
  },
  btnDisabled: { opacity: 0.5 },
  btnText: { color: "#030406", fontWeight: "700", fontSize: 15 },
  error: { color: "#D4545E", marginVertical: 4 },
  errorPad: { color: "#D4545E", paddingHorizontal: 16, paddingTop: 8 },
  ok: { color: "#4ADE80", marginTop: 8 },
});
