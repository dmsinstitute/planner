/** Inline DMS Planner mark — calendar with check. */
export default function BrandMark({
  size = 28,
  className,
  title = "DMS Planner",
}: {
  size?: number;
  className?: string;
  title?: string;
}) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 512 512"
      width={size}
      height={size}
      className={className}
      role="img"
      aria-label={title}
    >
      <rect width="512" height="512" rx="108" fill="#4CC2FF" />
      <rect x="140" y="0" width="58" height="88" rx="18" fill="#111111" />
      <rect x="314" y="0" width="58" height="88" rx="18" fill="#111111" />
      <path
        fill="none"
        stroke="#111111"
        strokeWidth="52"
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M156 292 232 368 368 208"
      />
    </svg>
  );
}
