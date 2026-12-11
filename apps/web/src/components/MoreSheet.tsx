import { useNavigate } from "react-router-dom";
import type { ReactNode } from "react";
import type { ToggleableModuleId } from "@dms/shared";
import { useModules } from "../lib/modules";
import {
  IconLearn,
  IconAi,
  IconAnalytics,
  IconCollab,
  IconGantt,
  IconGoals,
  IconHelp,
  IconKanban,
  IconKnowledge,
  IconProjects,
  IconReminders,
  IconSettings,
  IconTime,
  IconWords,
} from "./NavIcons";

export type MoreMenuItem = {
  to: string;
  label: string;
  icon: ReactNode;
  moduleId?: ToggleableModuleId;
};

type Props = {
  open: boolean;
  onClose: () => void;
  items: MoreMenuItem[];
};

/** Phone/tablet “More” sheet: vertical icon rows, Settings pinned at bottom. */
export default function MoreSheet({ open, onClose, items }: Props) {
  const navigate = useNavigate();
  const { isEnabled, updateSettings } = useModules();

  if (!open) return null;

  async function openItem(item: MoreMenuItem) {
    try {
      if (item.moduleId && !isEnabled(item.moduleId)) {
        await updateSettings({
          enabledModules: { [item.moduleId]: true },
        });
      }
      navigate(item.to);
    } finally {
      onClose();
    }
  }

  return (
    <div className="more-sheet" role="dialog" aria-modal="true" aria-label="More">
      <button
        type="button"
        className="more-sheet-scrim"
        aria-label="Close"
        onClick={onClose}
      />
      <div className="more-sheet-panel">
        <div className="more-sheet-handle" aria-hidden />
        <nav className="more-sheet-nav" aria-label="More destinations">
          {items.map((item) => (
            <button
              key={item.to}
              type="button"
              className={`more-sheet-link${locationPathActive(item.to) ? " active" : ""}`}
              onClick={() => void openItem(item)}
            >
              <span className="more-sheet-ico" aria-hidden>
                {item.icon}
              </span>
              <span className="more-sheet-label">{item.label}</span>
            </button>
          ))}
        </nav>
        <button
          type="button"
          className={`more-sheet-link${locationPathActive("/help") ? " active" : ""}`}
          onClick={() => {
            navigate("/help");
            onClose();
          }}
        >
          <span className="more-sheet-ico" aria-hidden>
            <IconHelp />
          </span>
          <span className="more-sheet-label">Help</span>
        </button>
        <button
          type="button"
          className={`more-sheet-link more-sheet-settings${locationPathActive("/settings") ? " active" : ""}`}
          onClick={() => {
            navigate("/settings");
            onClose();
          }}
        >
          <span className="more-sheet-ico" aria-hidden>
            <IconSettings />
          </span>
          <span className="more-sheet-label">Settings</span>
        </button>
      </div>
    </div>
  );
}

function locationPathActive(to: string) {
  if (typeof window === "undefined") return false;
  const path = window.location.pathname;
  return path === to || path.startsWith(`${to}/`);
}

/** Secondary destinations for the More launcher (always listed). */
export function buildMoreMenuItems(): MoreMenuItem[] {
  return [
    {
      to: "/learn",
      label: "Learn",
      icon: <IconLearn />,
      moduleId: "learn",
    },
    {
      to: "/projects",
      label: "Projects",
      icon: <IconProjects />,
      moduleId: "projects",
    },
    {
      to: "/goals",
      label: "Goals",
      icon: <IconGoals />,
      moduleId: "goals",
    },
    {
      to: "/reminders",
      label: "Reminders",
      icon: <IconReminders />,
      moduleId: "reminders",
    },
    {
      to: "/kanban",
      label: "Kanban",
      icon: <IconKanban />,
      moduleId: "kanban",
    },
    {
      to: "/gantt",
      label: "Gantt",
      icon: <IconGantt />,
      moduleId: "gantt",
    },
    {
      to: "/work",
      label: "Work",
      icon: <IconTime />,
    },
    {
      to: "/knowledge",
      label: "Knowledge",
      icon: <IconKnowledge />,
      moduleId: "knowledgeGraph",
    },
    {
      to: "/aac",
      label: "Words",
      icon: <IconWords />,
      moduleId: "aac",
    },
    {
      to: "/analytics",
      label: "Analytics",
      icon: <IconAnalytics />,
      moduleId: "analytics",
    },
    {
      to: "/collaboration",
      label: "Collaboration",
      icon: <IconCollab />,
      moduleId: "collaboration",
    },
    {
      to: "/ai-scheduling",
      label: "AI Scheduling",
      icon: <IconAi />,
      moduleId: "aiScheduling",
    },
  ];
}
