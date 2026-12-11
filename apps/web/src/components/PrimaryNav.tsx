import {
  useRef,
  useState,
  type DragEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import { NavLink } from "react-router-dom";
import {
  reorderNav,
  useNavOrder,
  useNavReorderEnabled,
  type NavItemId,
} from "../hooks/useNavOrder";

export type PrimaryNavItem = {
  id: NavItemId;
  to: string;
  label: string;
  enabled: boolean;
  badge?: ReactNode;
  /** Extra row rendered immediately after this item (e.g. running timer). */
  after?: ReactNode;
};

export default function PrimaryNav({ items }: { items: PrimaryNavItem[] }) {
  const { order, setOrder } = useNavOrder();
  const [reorderEnabled] = useNavReorderEnabled();
  const [draftOrder, setDraftOrder] = useState<NavItemId[] | null>(null);
  const [draggingId, setDraggingId] = useState<NavItemId | null>(null);
  const suppressClick = useRef(false);
  const liveOrder = draftOrder ?? order;

  const byId = new Map(items.map((item) => [item.id, item]));
  const visible = liveOrder
    .map((id) => byId.get(id))
    .filter((item): item is PrimaryNavItem => Boolean(item?.enabled));

  function onDragStart(e: DragEvent, id: NavItemId) {
    if (!reorderEnabled) {
      e.preventDefault();
      return;
    }
    e.dataTransfer.setData("application/x-dms-nav", id);
    e.dataTransfer.effectAllowed = "move";
    setDraggingId(id);
    setDraftOrder(order);
    suppressClick.current = false;
  }

  function onDragOver(e: DragEvent, overId: NavItemId) {
    if (!reorderEnabled) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    if (!draggingId || draggingId === overId) return;
    setDraftOrder((prev) => reorderNav(prev ?? order, draggingId, overId));
  }

  function commitDraft() {
    if (draftOrder) setOrder(draftOrder);
    setDraftOrder(null);
    setDraggingId(null);
    suppressClick.current = true;
    window.setTimeout(() => {
      suppressClick.current = false;
    }, 0);
  }

  function onDrop(e: DragEvent) {
    if (!reorderEnabled) return;
    e.preventDefault();
    commitDraft();
  }

  function onDragEnd() {
    if (!reorderEnabled) {
      setDraftOrder(null);
      setDraggingId(null);
      return;
    }
    commitDraft();
  }

  function onClick(e: MouseEvent) {
    if (suppressClick.current) {
      e.preventDefault();
      suppressClick.current = false;
    }
  }

  return (
    <nav className="nav" aria-label="Primary">
      {visible.map((item) => (
        <div key={item.id} className="nav-item">
          <NavLink
            to={item.to}
            draggable={reorderEnabled}
            title={reorderEnabled ? "Drag to reorder" : undefined}
            className={({ isActive }) =>
              [
                isActive ? "active" : "",
                draggingId === item.id ? "nav-dragging" : "",
              ]
                .filter(Boolean)
                .join(" ")
            }
            onDragStart={(e) => onDragStart(e, item.id)}
            onDragOver={(e) => onDragOver(e, item.id)}
            onDrop={onDrop}
            onDragEnd={onDragEnd}
            onClick={onClick}
          >
            {item.label}
            {item.badge}
          </NavLink>
          {item.after}
        </div>
      ))}
    </nav>
  );
}
