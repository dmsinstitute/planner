type Props = {
  collapsed: boolean;
  onToggle: () => void;
  /** Accessible name when expanded (action = collapse). */
  labelCollapse: string;
  /** Accessible name when collapsed (action = expand). */
  labelExpand: string;
  className?: string;
};

/** Chevron control for collapsing side panels. */
export default function PanelCollapseButton({
  collapsed,
  onToggle,
  labelCollapse,
  labelExpand,
  className = "",
}: Props) {
  return (
    <button
      type="button"
      className={`panel-collapse-btn ${className}`.trim()}
      aria-label={collapsed ? labelExpand : labelCollapse}
      aria-expanded={!collapsed}
      title={collapsed ? labelExpand : labelCollapse}
      onClick={onToggle}
    >
      <span className="panel-collapse-icon" aria-hidden>
        {collapsed ? "›" : "‹"}
      </span>
    </button>
  );
}
