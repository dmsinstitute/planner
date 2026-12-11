import { useRef, type ReactNode } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import type { Note } from "@dms/shared";

const VIRTUALIZE_THRESHOLD = 60;
const EST_ROW_HEIGHT = 56;

type Props = {
  notes: Note[];
  renderRow: (note: Note) => ReactNode;
  className?: string;
};

/** Plain list under the threshold; virtualizes long notebooks for iPad scroll. */
export function VirtualNoteList({ notes, renderRow, className }: Props) {
  const parentRef = useRef<HTMLDivElement>(null);
  const virtualize = notes.length > VIRTUALIZE_THRESHOLD;

  const virtualizer = useVirtualizer({
    count: virtualize ? notes.length : 0,
    getScrollElement: () => parentRef.current,
    estimateSize: () => EST_ROW_HEIGHT,
    overscan: 10,
  });

  if (!virtualize) {
    return (
      <div className={className ?? "notes-page-list"}>
        {notes.map((note) => renderRow(note))}
      </div>
    );
  }

  return (
    <div
      ref={parentRef}
      className={`${className ?? "notes-page-list"} notes-page-list-virtual`}
    >
      <div
        style={{
          height: virtualizer.getTotalSize(),
          width: "100%",
          position: "relative",
        }}
      >
        {virtualizer.getVirtualItems().map((item) => {
          const note = notes[item.index]!;
          return (
            <div
              key={note.id}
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
              {renderRow(note)}
            </div>
          );
        })}
      </div>
    </div>
  );
}
