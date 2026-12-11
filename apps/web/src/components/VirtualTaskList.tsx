import { useRef, type ReactNode } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import type { Task } from "@dms/shared";

const VIRTUALIZE_THRESHOLD = 100;
const EST_ROW_HEIGHT = 64;

type Props = {
  tasks: Task[];
  renderRow: (task: Task) => ReactNode;
};

/** Renders a plain list under the threshold; virtualizes when large. */
export function VirtualTaskList({ tasks, renderRow }: Props) {
  const parentRef = useRef<HTMLDivElement>(null);
  const virtualize = tasks.length > VIRTUALIZE_THRESHOLD;

  const virtualizer = useVirtualizer({
    count: virtualize ? tasks.length : 0,
    getScrollElement: () => parentRef.current,
    estimateSize: () => EST_ROW_HEIGHT,
    overscan: 8,
  });

  if (!virtualize) {
    return (
      <div className="task-list">{tasks.map((task) => renderRow(task))}</div>
    );
  }

  return (
    <div
      ref={parentRef}
      className="task-list task-list-virtual"
      style={{ maxHeight: "min(70vh, 720px)", overflow: "auto" }}
    >
      <div
        style={{
          height: virtualizer.getTotalSize(),
          width: "100%",
          position: "relative",
        }}
      >
        {virtualizer.getVirtualItems().map((item) => {
          const task = tasks[item.index]!;
          return (
            <div
              key={task.id}
              data-index={item.index}
              ref={virtualizer.measureElement}
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                width: "100%",
                transform: `translateY(${item.start}px)`,
              }}
            >
              {renderRow(task)}
            </div>
          );
        })}
      </div>
    </div>
  );
}
