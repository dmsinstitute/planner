import { lazy, Suspense, useEffect, useState } from "react";
import {
  NavLink,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from "react-router-dom";
import type { User } from "@dms/shared";
import { AUTH_EXPIRED_EVENT, api, getUserId } from "./api/client";
import {
  clearSession,
  enterCloudSession,
  enterLocalSession,
  getAuthMode,
  isCloudUserId,
  isLocalMode,
  localGuestUser,
} from "./api/session";
import QuickAddFab from "./components/QuickAddFab";
import QuickAdd from "./components/QuickAdd";
import PanelCollapseButton from "./components/PanelCollapseButton";
import PrimaryNav from "./components/PrimaryNav";
import { IosInstallBanner } from "./components/IosInstallGuide";
import { ClosedAppPushBanner } from "./components/ClosedAppPushBanner";
import {
  IconCalendar,
  IconCards,
  IconMore,
  IconNotes,
  IconPlan,
  IconTasks,
  IconWords,
} from "./components/NavIcons";
import { useShowFlashcardNavBadge } from "./hooks/useFlashcardNavBadge";
import { useShowQuickAddFab } from "./hooks/useShowQuickAddFab";
import { useNotificationPoll } from "./hooks/useNotificationPoll";
import { useAutoWebPush } from "./hooks/useAutoWebPush";
import { useLocalBackupScheduler } from "./hooks/useLocalBackup";
import { usePersistedCollapse } from "./hooks/usePersistedCollapse";
import { ActiveContextProvider } from "./hooks/useContexts";
import AreaSwitcher from "./components/AreaSwitcher";
import BrandMark from "./components/BrandMark";
import MoreSheet, { buildMoreMenuItems } from "./components/MoreSheet";
import { ModuleProvider, useModules } from "./lib/modules";
import { TIMER_CHANGED_EVENT } from "./lib/timerEvents";
import { formatHms } from "@dms/shared";
import { liveElapsedSeconds, useWorkStatus } from "./hooks/useWork";
import {
  applyClientPlatform,
  detectClientPlatform,
  type ClientPlatform,
} from "./lib/platform";
import { initTheme } from "./lib/theme";
import { initTimeFormat } from "./hooks/useTimeFormat";
import AuthCallbackPage from "./pages/AuthCallbackPage";
import CalendarPage from "./pages/CalendarPage";
import HomePage from "./pages/HomePage";
import PlannerPage from "./pages/PlannerPage";
import PrivacyPage from "./pages/PrivacyPage";
import ProjectDetailPage from "./pages/ProjectDetailPage";
import ProjectsPage from "./pages/ProjectsPage";
import SettingsPage from "./pages/SettingsPage";
import TasksPage from "./pages/TasksPage";
import TrashPage from "./pages/TrashPage";
import TermsPage from "./pages/TermsPage";
import { RouteErrorBoundary } from "./components/RouteErrorBoundary";

const NotesPage = lazy(() => import("./pages/NotesPage"));
const LearnPage = lazy(() => import("./pages/LearnPage"));
/** Same chunk as NotesPage — avoid a second lazy wrapper for /notes/:id. */
const NoteEditorPage = NotesPage;
const KnowledgePage = lazy(() => import("./pages/KnowledgePage"));
const FlashcardsPage = lazy(() => import("./pages/FlashcardsPage"));
const AacPage = lazy(() => import("./pages/AacPage"));
const KanbanPage = lazy(() => import("./pages/KanbanPage"));
const GanttPage = lazy(() => import("./pages/GanttPage"));
const TimeTrackingPage = lazy(() => import("./pages/TimeTrackingPage"));
const WorkPage = lazy(() => import("./pages/WorkPage"));
const GoalsPage = lazy(() => import("./pages/GoalsPage"));
const RemindersPage = lazy(() => import("./pages/RemindersPage"));
const AnalyticsPage = lazy(() => import("./pages/AnalyticsPage"));
const CollaborationPage = lazy(() => import("./pages/CollaborationPage"));
const AiSchedulingPage = lazy(() => import("./pages/AiSchedulingPage"));
const SearchOverlay = lazy(() => import("./pages/SearchOverlay"));
const HelpPage = lazy(() => import("./pages/HelpPage"));

function isTypingTarget(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  const tag = el.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  return el.isContentEditable;
}

function AuthenticatedApp({
  user,
  onLogout,
}: {
  user: User;
  onLogout: () => void;
}) {
  const { isEnabled } = useModules();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchOpen, setSearchOpen] = useState(false);
  const [quickAdd, setQuickAdd] = useState<"task" | "reminder" | null>(null);
  const [client, setClient] = useState<ClientPlatform>(() =>
    detectClientPlatform(),
  );
  const [railOpen, setRailOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [navCollapsed, setNavCollapsed] = usePersistedCollapse(
    "dms-nav-collapsed",
  );

  const projectsOn = isEnabled("projects");
  const notesOn = isEnabled("notes");
  const knowledgeOn = notesOn && isEnabled("knowledgeGraph");
  const flashcardsOn = isEnabled("flashcards");
  const learnOn = isEnabled("learn");
  const aacOn = isEnabled("aac");
  const [showFlashcardBadge] = useShowFlashcardNavBadge();
  const [showQuickAddFab] = useShowQuickAddFab();
  const kanbanOn = isEnabled("kanban");
  const ganttOn = isEnabled("gantt");
  const timeOn = isEnabled("time");
  const goalsOn = isEnabled("goals");
  const remindersOn = isEnabled("reminders");
  const analyticsOn = isEnabled("analytics");
  const collaborationOn = isEnabled("collaboration");
  const aiSchedulingOn = isEnabled("aiScheduling");
  const homePath = notesOn && client.notesFirst ? "/notes" : "/planner";
  /** Phone, tablet/iPad, or narrow / split-screen desktop → drawer + bottom tabs */
  const compactChrome = client.compact;
  const [flashDue, setFlashDue] = useState(0);
  const [runningTimer, setRunningTimer] = useState<{
    title: string;
    startedAt: string;
    elapsedMinutes: number;
  } | null>(null);
  const workStatusQ = useWorkStatus();
  const [workNow, setWorkNow] = useState(() => Date.now());
  const workRunning = workStatusQ.data?.status === "running";
  const workPaused = workStatusQ.data?.status === "paused";
  const workElapsed = workStatusQ.data
    ? liveElapsedSeconds({
        status: workStatusQ.data.status,
        closedSessionSeconds: workStatusQ.data.closedSessionSeconds,
        runningStart: workStatusQ.data.runningInterval?.startTime ?? null,
        serverNow: workStatusQ.data.serverNow,
        nowMs: workNow,
      })
    : 0;

  useEffect(() => {
    if (!workRunning) return;
    const id = window.setInterval(() => setWorkNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [workRunning]);

  const { alert: reminderAlert, dismissAlert: dismissReminderAlert } =
    useNotificationPoll(true);
  const webPush = useAutoWebPush();
  useLocalBackupScheduler();


  useEffect(() => {
    // iPad / Notes-first: warm the Notes chunk before the user taps home.
    if (notesOn && client.notesFirst) {
      void import("./pages/NotesPage");
    }
  }, [notesOn, client.notesFirst]);

  useEffect(() => {
    if (!timeOn) {
      setRunningTimer(null);
      return;
    }
    let cancelled = false;
    const poll = () => {
      void api.time
        .running()
        .then((tasks) => {
          if (cancelled) return;
          const t = tasks.find((x) => x.timerStartedAt);
          if (!t?.timerStartedAt) {
            setRunningTimer(null);
            return;
          }
          const elapsed = Math.max(
            1,
            Math.round(
              (Date.now() - new Date(t.timerStartedAt).getTime()) / 60_000,
            ),
          );
          setRunningTimer({
            title: t.title,
            startedAt: t.timerStartedAt,
            elapsedMinutes: elapsed,
          });
        })
        .catch(() => {
          /* optional */
        });
    };
    poll();
    const id = window.setInterval(poll, 15_000);
    window.addEventListener(TIMER_CHANGED_EVENT, poll);
    return () => {
      cancelled = true;
      window.clearInterval(id);
      window.removeEventListener(TIMER_CHANGED_EVENT, poll);
    };
  }, [timeOn]);

  useEffect(() => {
    if (!flashcardsOn || !showFlashcardBadge) {
      setFlashDue(0);
      return;
    }
    let cancelled = false;
    const load = () => {
      void api.flashcards
        .stats()
        .then((s) => {
          if (!cancelled) setFlashDue(s.due);
        })
        .catch(() => {
          /* optional */
        });
    };
    load();
    const t = window.setInterval(load, 60_000);
    return () => {
      cancelled = true;
      window.clearInterval(t);
    };
  }, [flashcardsOn, showFlashcardBadge, location.pathname]);

  useEffect(() => {
    const info = applyClientPlatform();
    setClient(info);
    const onResize = () => setClient(applyClientPlatform());
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    setRailOpen(false);
    setQuickAdd(null);
    setMoreOpen(false);
    if (location.pathname === "/search") {
      setSearchOpen(true);
    } else {
      setSearchOpen(false);
    }
  }, [location.pathname]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        if (moreOpen) {
          setMoreOpen(false);
          return;
        }
        if (searchOpen) {
          setSearchOpen(false);
          if (location.pathname === "/search") navigate(-1);
          return;
        }
        if (quickAdd) {
          setQuickAdd(null);
          return;
        }
        return;
      }

      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (isTypingTarget(e.target)) return;

      if (e.key === "/") {
        e.preventDefault();
        setSearchOpen(true);
        return;
      }
      if (showQuickAddFab && (e.key === "t" || e.key === "T" || e.key === "n" || e.key === "N")) {
        e.preventDefault();
        setQuickAdd("task");
        return;
      }
      if (showQuickAddFab && (e.key === "r" || e.key === "R")) {
        e.preventDefault();
        setQuickAdd("reminder");
        return;
      }
      if ((e.key === "t" || e.key === "T") && !showQuickAddFab) {
        e.preventDefault();
        navigate("/tasks");
        return;
      }
      if (e.key === "c" || e.key === "C") {
        e.preventDefault();
        navigate("/calendar");
        return;
      }
      if (e.key === "p" || e.key === "P") {
        e.preventDefault();
        if (projectsOn) navigate("/projects");
        return;
      }
      if ((e.key === "o" || e.key === "O") && notesOn) {
        e.preventDefault();
        navigate("/notes");
        return;
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    navigate,
    searchOpen,
    quickAdd,
    moreOpen,
    location.pathname,
    projectsOn,
    notesOn,
    showQuickAddFab,
  ]);

  function closeSearch() {
    setSearchOpen(false);
    if (location.pathname === "/search") {
      navigate(homePath);
    }
  }

  const shellClass = [
    "app-shell",
    compactChrome ? "tablet-shell compact-shell" : "",
    client.notesFirst ? "notes-first" : "",
    railOpen ? "rail-open" : "",
    !compactChrome && navCollapsed ? "nav-collapsed" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={shellClass}>
      {compactChrome && client.formFactor !== "phone" && (
        <button
          type="button"
          className="tablet-menu-btn"
          aria-label="Open menu"
          onClick={() => setRailOpen((v) => !v)}
        >
          Menu
        </button>
      )}
      {compactChrome && railOpen && (
        <button
          type="button"
          className="tablet-scrim"
          aria-label="Close menu"
          onClick={() => setRailOpen(false)}
        />
      )}
      <aside className="sidebar">
        {!compactChrome && navCollapsed ? (
          <div className="sidebar-collapsed-strip">
            <BrandMark size={28} className="brand-mark brand-mark--rail" />
            {showQuickAddFab && (
              <button
                type="button"
                className="nav-rail-quick-add"
                aria-label="Quick Add"
                title="Quick Add — Task (T) or Reminder (R)"
                onClick={() => setQuickAdd("task")}
              >
                +
              </button>
            )}
            <PanelCollapseButton
              collapsed
              onToggle={() => setNavCollapsed(false)}
              labelCollapse="Collapse navigation"
              labelExpand="Expand navigation"
              className="panel-collapse-btn--rail"
            />
          </div>
        ) : (
          <>
            <div className="sidebar-head">
              <div className="sidebar-brand-block">
                <div className="brand-lockup">
                  <BrandMark size={32} className="brand-mark" />
                  <h1 className="brand">DMS Planner</h1>
                </div>
              </div>
              {!compactChrome && (
                <PanelCollapseButton
                  collapsed={false}
                  onToggle={() => setNavCollapsed(true)}
                  labelCollapse="Collapse navigation"
                  labelExpand="Expand navigation"
                />
              )}
            </div>
            <AreaSwitcher compact className="sidebar-area-switcher" />
            <PrimaryNav
              items={[
                { id: "notes", to: "/notes", label: "Notes", enabled: notesOn },
                { id: "learn", to: "/learn", label: "Learn", enabled: learnOn },
                {
                  id: "knowledge",
                  to: "/knowledge",
                  label: "Knowledge",
                  enabled: knowledgeOn,
                },
                {
                  id: "flashcards",
                  to: "/flashcards",
                  label: "Flashcards",
                  enabled: flashcardsOn,
                  badge:
                    showFlashcardBadge && flashDue > 0 ? (
                      <span
                        className="nav-badge"
                        aria-label={`${flashDue} due`}
                      >
                        {flashDue > 99 ? "99+" : flashDue}
                      </span>
                    ) : null,
                },
                {
                  id: "aac",
                  to: "/aac",
                  label: "Words",
                  enabled: aacOn,
                },
                {
                  id: "projects",
                  to: "/projects",
                  label: "Projects",
                  enabled: projectsOn,
                },
                {
                  id: "goals",
                  to: "/goals",
                  label: "Goals",
                  enabled: goalsOn,
                },
                {
                  id: "reminders",
                  to: "/reminders",
                  label: "Reminders",
                  enabled: remindersOn,
                },
                { id: "tasks", to: "/tasks", label: "Tasks", enabled: true },
                {
                  id: "kanban",
                  to: "/kanban",
                  label: "Kanban",
                  enabled: kanbanOn,
                },
                {
                  id: "gantt",
                  to: "/gantt",
                  label: "Gantt",
                  enabled: ganttOn,
                },
                {
                  id: "time",
                  to: "/work",
                  label: "Work",
                  enabled: true,
                  after:
                    workRunning || workPaused ? (
                      <NavLink
                        to="/work"
                        className="timer-chip"
                        title={
                          workStatusQ.data?.taskTitle ??
                          (workPaused ? "Paused" : "Working")
                        }
                      >
                        <span className="timer-chip-dot" aria-hidden />
                        <span className="timer-chip-text">
                          <span className="timer-chip-title">
                            {workStatusQ.data?.taskTitle ?? "Work"}
                          </span>
                          <span className="timer-chip-elapsed">
                            {workPaused ? "Paused · " : ""}
                            {formatHms(workElapsed)}
                          </span>
                        </span>
                      </NavLink>
                    ) : timeOn && runningTimer ? (
                      <NavLink
                        to="/time"
                        className="timer-chip"
                        title={`${runningTimer.title} · ${runningTimer.elapsedMinutes}m`}
                      >
                        <span className="timer-chip-dot" aria-hidden />
                        <span className="timer-chip-text">
                          <span className="timer-chip-title">
                            {runningTimer.title}
                          </span>
                          <span className="timer-chip-elapsed">
                            {runningTimer.elapsedMinutes}m
                          </span>
                        </span>
                      </NavLink>
                    ) : null,
                },
                {
                  id: "calendar",
                  to: "/calendar",
                  label: "Calendar",
                  enabled: true,
                },
                {
                  id: "planner",
                  to: "/planner",
                  label: "Planner",
                  enabled: true,
                },
                {
                  id: "aiScheduling",
                  to: "/ai-scheduling",
                  label: "AI Schedule",
                  enabled: aiSchedulingOn,
                },
                {
                  id: "analytics",
                  to: "/analytics",
                  label: "Analytics",
                  enabled: analyticsOn,
                },
                {
                  id: "collaboration",
                  to: "/collaboration",
                  label: "Collaborate",
                  enabled: collaborationOn,
                },
              ]}
            />
            <nav className="nav nav-secondary" aria-label="Secondary">
              {showQuickAddFab && (
                <div className="nav-quick-add" role="group" aria-label="Quick Add">
                  <span className="nav-quick-add-label">Quick Add</span>
                  <span className="nav-quick-btns">
                    <button
                      type="button"
                      className="nav-quick-btn"
                      onClick={() => setQuickAdd("task")}
                      title="Add task — T"
                      aria-label="Quick Add Task (T)"
                    >
                      T
                    </button>
                    <button
                      type="button"
                      className="nav-quick-btn"
                      onClick={() => setQuickAdd("reminder")}
                      title="Add reminder — R"
                      aria-label="Quick Add Reminder (R)"
                    >
                      R
                    </button>
                  </span>
                </div>
              )}
              <button
                type="button"
                className="nav-command"
                onClick={() => setSearchOpen(true)}
              >
                Search
                <kbd>/</kbd>
              </button>
              <NavLink
                to="/settings"
                className={({ isActive }) => (isActive ? "active" : "")}
              >
                Settings
              </NavLink>
              <NavLink
                to="/help"
                className={({ isActive }) => (isActive ? "active" : "")}
              >
                Help
              </NavLink>
            </nav>
            <div className="user-chip">
              <div title={isLocalMode() ? "Local" : user.displayName}>
                {isLocalMode() ? "Local" : user.displayName}
              </div>
              <div title={isLocalMode() ? "This device · not signed in" : user.email}>
                {isLocalMode()
                  ? "This device · not signed in"
                  : user.email}
              </div>
              {isLocalMode() ? (
                <NavLink to="/login" className="btn ghost">
                  Sign in
                </NavLink>
              ) : (
                <button className="btn ghost" type="button" onClick={onLogout}>
                  Sign out
                </button>
              )}
            </div>
          </>
        )}
      </aside>
      <main className="main">
        <IosInstallBanner client={client} />
        <ClosedAppPushBanner
          client={client}
          status={isLocalMode() ? "unsupported" : webPush.status}
          busy={webPush.busy}
          onEnable={() => void webPush.enable(true)}
        />
        {compactChrome && (
          <div className="main-area-bar">
            <AreaSwitcher compact />
          </div>
        )}
        <RouteErrorBoundary>
          <Suspense fallback={<div className="empty">Loading…</div>}>
            <Routes>
            <Route path="/" element={<Navigate to={homePath} replace />} />
            <Route
              path="/projects"
              element={
                projectsOn ? (
                  <ProjectsPage />
                ) : (
                  <Navigate to={homePath} replace />
                )
              }
            />
            <Route
              path="/projects/:projectId"
              element={
                projectsOn ? (
                  <ProjectDetailPage />
                ) : (
                  <Navigate to={homePath} replace />
                )
              }
            />
            <Route path="/tasks" element={<TasksPage />} />
            <Route path="/calendar" element={<CalendarPage />} />
            <Route path="/planner" element={<PlannerPage />} />
            <Route path="/work" element={<WorkPage />} />
            <Route
              path="/notes"
              element={
                notesOn ? <NotesPage /> : <Navigate to="/planner" replace />
              }
            />
            <Route
              path="/notes/:noteId"
              element={
                notesOn ? <NoteEditorPage /> : <Navigate to="/planner" replace />
              }
            />
            <Route
              path="/learn"
              element={learnOn ? <LearnPage /> : <Navigate to={homePath} replace />}
            />
            <Route
              path="/learn/:noteId"
              element={learnOn ? <LearnPage /> : <Navigate to={homePath} replace />}
            />
            <Route
              path="/knowledge"
              element={
                knowledgeOn ? (
                  <KnowledgePage />
                ) : (
                  <Navigate to={notesOn ? "/notes" : "/planner"} replace />
                )
              }
            />
            <Route
              path="/flashcards"
              element={
                flashcardsOn ? (
                  <FlashcardsPage />
                ) : (
                  <Navigate to={homePath} replace />
                )
              }
            />
            <Route
              path="/aac"
              element={
                aacOn ? <AacPage /> : <Navigate to={homePath} replace />
              }
            />
            <Route
              path="/kanban"
              element={
                kanbanOn ? <KanbanPage /> : <Navigate to={homePath} replace />
              }
            />
            <Route
              path="/gantt"
              element={
                ganttOn ? <GanttPage /> : <Navigate to={homePath} replace />
              }
            />
            <Route
              path="/time"
              element={
                timeOn ? (
                  <TimeTrackingPage />
                ) : (
                  <Navigate to={homePath} replace />
                )
              }
            />
            <Route
              path="/goals"
              element={
                goalsOn ? <GoalsPage /> : <Navigate to={homePath} replace />
              }
            />
            <Route
              path="/reminders"
              element={
                remindersOn ? (
                  <RemindersPage />
                ) : (
                  <Navigate to={homePath} replace />
                )
              }
            />
            <Route
              path="/analytics"
              element={
                analyticsOn ? (
                  <AnalyticsPage />
                ) : (
                  <Navigate to={homePath} replace />
                )
              }
            />
            <Route
              path="/collaboration"
              element={
                collaborationOn ? (
                  <CollaborationPage />
                ) : (
                  <Navigate to={homePath} replace />
                )
              }
            />
            <Route
              path="/ai-scheduling"
              element={
                aiSchedulingOn ? (
                  <AiSchedulingPage />
                ) : (
                  <Navigate to={homePath} replace />
                )
              }
            />
            <Route
              path="/search"
              element={<Navigate to={homePath} replace />}
            />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/help" element={<HelpPage />} />
            <Route path="/trash" element={<TrashPage />} />
            <Route path="/privacy" element={<PrivacyPage />} />
            <Route path="/terms" element={<TermsPage />} />
            <Route path="/login" element={<Navigate to="/" replace />} />
          </Routes>
          </Suspense>
        </RouteErrorBoundary>
      </main>

      {reminderAlert && (
        <div className="reminder-toast" role="alertdialog" aria-live="assertive">
          <div className="reminder-toast-body">
            <strong>{reminderAlert.title}</strong>
            {reminderAlert.body && <p>{reminderAlert.body}</p>}
          </div>
          <div className="reminder-toast-actions">
            {reminderAlert.href && (
              <button
                type="button"
                className="btn"
                onClick={() => {
                  const href = reminderAlert.href!;
                  dismissReminderAlert();
                  navigate(href);
                }}
              >
                Open
              </button>
            )}
            <button
              type="button"
              className="btn secondary"
              onClick={dismissReminderAlert}
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {compactChrome && showQuickAddFab && (
        <QuickAddFab
          onAddTask={() => setQuickAdd("task")}
          onAddReminder={() => setQuickAdd("reminder")}
        />
      )}

      {compactChrome && (
        <nav className="tablet-tabs" aria-label="Primary">
          {notesOn && client.notesFirst && (
            <NavLink
              to="/notes"
              className={({ isActive }) => (isActive ? "active" : "")}
            >
              <IconNotes />
              <span className="tab-label">Notes</span>
            </NavLink>
          )}
          <NavLink
            to="/tasks"
            className={({ isActive }) => (isActive ? "active" : "")}
          >
            <IconTasks />
            <span className="tab-label">Tasks</span>
          </NavLink>
          <NavLink
            to="/calendar"
            className={({ isActive }) => (isActive ? "active" : "")}
          >
            <IconCalendar />
            <span className="tab-label">Calendar</span>
          </NavLink>
          <NavLink
            to="/planner"
            className={({ isActive }) => (isActive ? "active" : "")}
          >
            <IconPlan />
            <span className="tab-label">Plan</span>
          </NavLink>
          {notesOn && !client.notesFirst && (
            <NavLink
              to="/notes"
              className={({ isActive }) => (isActive ? "active" : "")}
            >
              <IconNotes />
              <span className="tab-label">Notes</span>
            </NavLink>
          )}
          {flashcardsOn && (
            <NavLink
              to="/flashcards"
              className={({ isActive }) => (isActive ? "active" : "")}
            >
              <IconCards />
              <span className="tab-label">Cards</span>
              {showFlashcardBadge && flashDue > 0 ? (
                <span className="nav-badge">{flashDue > 9 ? "9+" : flashDue}</span>
              ) : null}
            </NavLink>
          )}
          {aacOn && (
            <NavLink
              to="/aac"
              className={({ isActive }) => (isActive ? "active" : "")}
            >
              <IconWords />
              <span className="tab-label">Words</span>
            </NavLink>
          )}
          <button
            type="button"
            className={`tab-more-btn${moreOpen || location.pathname.startsWith("/settings") ? " active" : ""}`}
            aria-expanded={moreOpen}
            aria-haspopup="dialog"
            onClick={() => setMoreOpen((v) => !v)}
          >
            <IconMore />
            <span className="tab-label">More</span>
          </button>
        </nav>
      )}

      <MoreSheet
        open={moreOpen}
        onClose={() => setMoreOpen(false)}
        items={buildMoreMenuItems()}
      />

      <Suspense fallback={null}>
        <SearchOverlay open={searchOpen} onClose={closeSearch} />
      </Suspense>
      <QuickAdd
        open={quickAdd !== null}
        initialTab={quickAdd ?? "task"}
        onClose={() => setQuickAdd(null)}
      />
    </div>
  );
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [googleError, setGoogleError] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    initTheme();
    initTimeFormat();
    applyClientPlatform();
    const onResize = () => applyClientPlatform();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function boot() {
      const uid = getUserId();
      const mode = getAuthMode();
      try {
        // Existing cloud users may only have dms_user_id (no dms_auth_mode yet).
        if (isCloudUserId(uid) && mode !== "local") {
          try {
            const me = await api.me();
            enterCloudSession(me.id);
            if (!cancelled) setUser(me);
          } catch {
            // No valid session cookie (e.g. first load after the auth upgrade):
            // never fall into Local silently — that looks like lost data.
            clearSession();
            if (!cancelled) {
              setEmailError("Your session ended — please sign in again.");
              navigate("/login", { replace: true });
            }
          }
          return;
        } else {
          enterLocalSession();
          const res = await api.localLogin();
          if (!cancelled) setUser(res.user ?? localGuestUser());
        }
      } catch {
        enterLocalSession();
        if (!cancelled) setUser(localGuestUser());
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void boot();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const err = params.get("error");
    if (location.pathname === "/" && err) setGoogleError(err);
  }, [location]);

  async function login() {
    enterLocalSession();
    const res = await api.localLogin();
    setUser(res.user ?? localGuestUser());
    navigate("/", { replace: true });
  }

  async function emailAuth(
    email: string,
    password: string,
    mode: "signin" | "register",
  ) {
    setEmailError(null);
    try {
      const res =
        mode === "register"
          ? await api.emailRegister({ email, password })
          : await api.emailLogin({ email, password });
      enterCloudSession(res.user.id);
      setUser(res.user);
      navigate("/", { replace: true });
    } catch (err) {
      setEmailError(err instanceof Error ? err.message : "Could not sign in");
    }
  }

  async function googleLogin() {
    try {
      const res = await fetch("/auth/google/status");
      const body = (await res.json().catch(() => ({}))) as {
        configured?: boolean;
        error?: string;
        hint?: string;
      };
      if (!body.configured) {
        setGoogleError(
          body.hint ??
            body.error ??
            "Google OAuth is not configured. Add GOOGLE_CLIENT_* to apps/api/.env, or sign in with email.",
        );
        return;
      }
      window.location.href = "/auth/google";
    } catch (err) {
      setGoogleError(
        err instanceof Error ? err.message : "Could not reach auth server",
      );
    }
  }

  useEffect(() => {
    const onExpired = () => {
      if (getAuthMode() !== "cloud") return;
      clearSession();
      setUser(null);
      setEmailError("Your session ended — please sign in again.");
      navigate("/login", { replace: true });
    };
    window.addEventListener(AUTH_EXPIRED_EVENT, onExpired);
    return () => window.removeEventListener(AUTH_EXPIRED_EVENT, onExpired);
  }, [navigate]);

  async function logout() {
    if (getAuthMode() === "cloud") {
      await api.logout().catch(() => undefined);
      clearSession();
    }
    enterLocalSession();
    const res = await api.localLogin();
    setUser(res.user ?? localGuestUser());
    navigate("/", { replace: true });
  }

  if (loading) {
    return <div className="login-page">Loading…</div>;
  }

  if (location.pathname === "/auth/callback") {
    return <AuthCallbackPage />;
  }

  // Legal pages: prefer static HTML from Caddy (/privacy/, /terms/).
  // Keep React fallbacks for client-side navigations without a trailing slash.
  const path = location.pathname.replace(/\/$/, "") || "/";
  if (path === "/privacy") {
    return <PrivacyPage />;
  }
  if (path === "/terms") {
    return <TermsPage />;
  }

  if (path === "/login") {
    return (
      <HomePage
        onLogin={login}
        onGoogleLogin={googleLogin}
        onEmailAuth={emailAuth}
        googleError={googleError}
        emailError={emailError}
      />
    );
  }

  if (!user) {
    return <div className="login-page">Loading…</div>;
  }

  return (
    <ModuleProvider>
      <ActiveContextProvider>
        <AuthenticatedApp user={user} onLogout={logout} />
      </ActiveContextProvider>
    </ModuleProvider>
  );
}
