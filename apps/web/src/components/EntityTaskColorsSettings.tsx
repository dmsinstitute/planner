import { useMemo } from "react";
import { useEntityTaskColors } from "../hooks/useEntityTaskColors";
import { useFoldersQuery } from "../hooks/useFolders";
import { useProjectsQuery } from "../hooks/useProjects";
import { flattenAllFolders, folderPathLabel } from "../lib/folderTree";

const PRESET = [
  "#0e6e8c",
  "#2f6f5e",
  "#c45c4a",
  "#c9a84a",
  "#5a6b7d",
  "#6b4c9a",
  "#b85c38",
  "#3d6b8e",
];

export default function EntityTaskColorsSettings() {
  const { colors, setFolderColor, setProjectColor } = useEntityTaskColors();
  const foldersQuery = useFoldersQuery("task");
  const projectsQuery = useProjectsQuery();
  const folders = useMemo(
    () => flattenAllFolders(foldersQuery.data ?? []),
    [foldersQuery.data],
  );
  const projects = (projectsQuery.data ?? []).filter((p) => !p.archived);

  return (
    <section id="task-colors" className="settings-section settings-section-spaced">
      <h2 className="settings-heading">Task colors</h2>
      <p className="settings-desc">
        Tint tasks (and planning blocks) by folder or project. Project color
        wins when both are set. Saved to your account.
      </p>

      <h3 className="settings-subheading">Folders</h3>
      {folders.length === 0 ? (
        <p className="settings-field-hint">No task folders yet.</p>
      ) : (
        <ul className="entity-color-list">
          {folders.map((f) => {
            const current = colors.folders[f.id] ?? "";
            return (
              <li key={f.id} className="entity-color-row">
                <span
                  className="entity-color-swatch"
                  style={{
                    background: current || "transparent",
                    borderColor: current || "var(--line)",
                  }}
                  aria-hidden
                />
                <span
                  className="entity-color-name"
                  style={{ paddingLeft: f.depth * 12 }}
                >
                  {folderPathLabel(folders, f.id)}
                </span>
                <input
                  type="color"
                  className="entity-color-input"
                  value={current || "#0e6e8c"}
                  aria-label={`Color for folder ${f.name}`}
                  onChange={(e) => setFolderColor(f.id, e.target.value)}
                />
                <div className="entity-color-presets" role="group">
                  {PRESET.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      className={`entity-color-preset${current === hex ? " on" : ""}`}
                      style={{ background: hex }}
                      aria-label={hex}
                      onClick={() => setFolderColor(f.id, hex)}
                    />
                  ))}
                </div>
                {current ? (
                  <button
                    type="button"
                    className="btn ghost"
                    onClick={() => setFolderColor(f.id, null)}
                  >
                    Clear
                  </button>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      <h3 className="settings-subheading settings-field-spaced">Projects</h3>
      {projects.length === 0 ? (
        <p className="settings-field-hint">No projects yet.</p>
      ) : (
        <ul className="entity-color-list">
          {projects.map((p) => {
            const current = colors.projects[p.id] ?? "";
            return (
              <li key={p.id} className="entity-color-row">
                <span
                  className="entity-color-swatch"
                  style={{
                    background: current || "transparent",
                    borderColor: current || "var(--line)",
                  }}
                  aria-hidden
                />
                <span className="entity-color-name">{p.name}</span>
                <input
                  type="color"
                  className="entity-color-input"
                  value={current || "#0e6e8c"}
                  aria-label={`Color for project ${p.name}`}
                  onChange={(e) => setProjectColor(p.id, e.target.value)}
                />
                <div className="entity-color-presets" role="group">
                  {PRESET.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      className={`entity-color-preset${current === hex ? " on" : ""}`}
                      style={{ background: hex }}
                      aria-label={hex}
                      onClick={() => setProjectColor(p.id, hex)}
                    />
                  ))}
                </div>
                {current ? (
                  <button
                    type="button"
                    className="btn ghost"
                    onClick={() => setProjectColor(p.id, null)}
                  >
                    Clear
                  </button>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
