import type { ReactNode } from "react";

type IconProps = { size?: number; className?: string };

function Svg({
  size = 16,
  className,
  children,
}: IconProps & { children: ReactNode }) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {children}
    </svg>
  );
}

/** Paper with a pencil — whiteboard / Excalidraw board. */
export function IconNoteBoard(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="4" y="3" width="12" height="18" rx="2" />
      <path d="M7 8h6M7 12h6M7 16h4" />
      <path d="M15 14.5 20.2 9.3l1.5 1.5L16.5 16H15v-1.5z" />
    </Svg>
  );
}

/** I-beam in a squircle — typed Markdown page. */
export function IconNoteText(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="3.5" y="3.5" width="17" height="17" rx="5" />
      <path d="M9.5 8h5M12 8v8M9.5 16h5" />
    </Svg>
  );
}

/** Notebook with a tab — OneNote-style freeform canvas page. */
export function IconNoteCanvas(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="4" y="3" width="14" height="18" rx="2" />
      <path d="M18 7h2.5M18 11h2.5M18 15h2.5" />
      <rect x="7" y="7" width="7" height="4" rx="1" />
      <path d="M7 15c1.5-1.5 2.5 1 4 0s2-1.5 3-.5" />
    </Svg>
  );
}

export function NoteKindIcon({
  board,
  canvas = false,
  size = 16,
  className,
}: {
  board: boolean;
  canvas?: boolean;
  size?: number;
  className?: string;
}) {
  if (canvas) return <IconNoteCanvas size={size} className={className} />;
  return board ? (
    <IconNoteBoard size={size} className={className} />
  ) : (
    <IconNoteText size={size} className={className} />
  );
}
