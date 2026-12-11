import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api, type KnowledgeGraph } from "../api/client";

type Mode = "focus" | "map";

export default function KnowledgePage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const focus = params.get("focus");
  const [data, setData] = useState<KnowledgeGraph | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [mode, setMode] = useState<Mode>("focus");
  const [selectedId, setSelectedId] = useState<string | null>(focus);

  useEffect(() => {
    void api.knowledge
      .graph(focus ? { focus } : undefined)
      .then((g) => {
        setData(g);
        setSelectedId(g.focusId ?? g.nodes[0]?.id ?? null);
      })
      .catch((err) =>
        setError(err instanceof Error ? err.message : "Failed to load"),
      );
  }, [focus]);

  const selected = data?.nodes.find((n) => n.id === selectedId) ?? null;

  const neighbors = useMemo(() => {
    if (!data || !selected) return { out: [], back: [] };
    const out = data.edges
      .filter((e) => e.sourceNoteId === selected.id)
      .map((e) => ({
        title: e.targetTitle,
        id: e.targetNoteId,
        resolved: e.resolved,
      }));
    const back = data.edges
      .filter((e) => e.targetNoteId === selected.id)
      .map((e) => {
        const src = data.nodes.find((n) => n.id === e.sourceNoteId);
        return { title: src?.title ?? "Note", id: e.sourceNoteId, resolved: true };
      });
    return { out, back };
  }, [data, selected]);

  const filteredNodes = useMemo(() => {
    if (!data) return [];
    const needle = q.trim().toLowerCase();
    if (!needle) return data.nodes;
    return data.nodes.filter(
      (n) =>
        n.title.toLowerCase().includes(needle) ||
        n.blurb.toLowerCase().includes(needle),
    );
  }, [data, q]);

  if (error && !data) {
    return <p className="settings-field-error">{error}</p>;
  }
  if (!data) return <div className="empty">Loading knowledge map…</div>;

  return (
    <div className="knowledge-page">
      <div className="page-head">
        <div>
          <h1>Knowledge</h1>
          <p>
            {data.stats.resolved} links · {data.stats.unresolved} missing targets
            · {data.stats.notes} notes
          </p>
        </div>
        <div className="cal-toolbar">
          <div className="note-view-toggle" role="group" aria-label="View">
            <button
              type="button"
              className={mode === "focus" ? "active" : ""}
              onClick={() => setMode("focus")}
            >
              Focus
            </button>
            <button
              type="button"
              className={mode === "map" ? "active" : ""}
              onClick={() => setMode("map")}
            >
              Map
            </button>
          </div>
          <Link className="btn secondary" to="/notes">
            Notes
          </Link>
        </div>
      </div>

      <p className="knowledge-tip">
        In any note, type <kbd>/</kbd> then choose <strong>Define a term</strong>{" "}
        — no special syntax to memorize.
      </p>

      <div className="knowledge-layout">
        <aside className="knowledge-rail">
          <input
            className="input search-field"
            placeholder="Find a concept…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <div className="knowledge-node-list">
            {filteredNodes.map((n) => (
              <button
                key={n.id}
                type="button"
                className={
                  n.id === selectedId
                    ? "knowledge-node-row active"
                    : "knowledge-node-row"
                }
                onClick={() => {
                  setSelectedId(n.id);
                  setParams(n.id === focus ? {} : { focus: n.id });
                }}
              >
                <div className="entity-title">{n.title}</div>
                <div className="entity-meta">
                  {n.blurb || "No preview yet"}
                </div>
              </button>
            ))}
            {filteredNodes.length === 0 && (
              <div className="empty">No matches.</div>
            )}
          </div>
        </aside>

        <section className="knowledge-main">
          {mode === "focus" && selected && (
            <div className="knowledge-focus panel">
              <div className="knowledge-focus-head">
                <h2>{selected.title}</h2>
                <button
                  type="button"
                  className="btn"
                  onClick={() => navigate(`/notes/${selected.id}`)}
                >
                  Open note
                </button>
              </div>
              <p className="knowledge-blurb">
                {selected.blurb || "This note doesn’t have a short preview yet."}
              </p>

              <div className="knowledge-cards">
                <div>
                  <div className="section-label">Links out</div>
                  {neighbors.out.length === 0 ? (
                    <p className="entity-meta">
                      None yet. Use /define or [[Title]] in the note.
                    </p>
                  ) : (
                    <ul className="link-list">
                      {neighbors.out.map((n, i) => (
                        <li key={`${n.title}-${i}`}>
                          {n.id ? (
                            <button
                              type="button"
                              className="linkish"
                              onClick={() => setSelectedId(n.id)}
                            >
                              [[{n.title}]]
                            </button>
                          ) : (
                            <span className="wiki-unresolved">
                              [[{n.title}]] (missing)
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div>
                  <div className="section-label">Linked from</div>
                  {neighbors.back.length === 0 ? (
                    <p className="entity-meta">Nothing points here yet.</p>
                  ) : (
                    <ul className="link-list">
                      {neighbors.back.map((n) => (
                        <li key={n.id}>
                          <button
                            type="button"
                            className="linkish"
                            onClick={() => setSelectedId(n.id!)}
                          >
                            {n.title}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </div>
          )}

          {mode === "focus" && !selected && (
            <div className="empty">
              Pick a concept on the left, or define one from a note with /.
            </div>
          )}

          {mode === "map" && (
            <KnowledgeMapCanvas
              data={data}
              selectedId={selectedId}
              onSelect={(id) => {
                setSelectedId(id);
                setMode("focus");
              }}
            />
          )}

          {data.unresolved.length > 0 && (
            <div className="knowledge-unresolved panel">
              <div className="section-label">Missing pages</div>
              <p className="entity-meta">
                These [[links]] don’t have a note yet — define them to grow the
                graph.
              </p>
              <ul className="link-list">
                {data.unresolved.slice(0, 12).map((u) => (
                  <li key={u.id}>
                    <span className="wiki-unresolved">[[{u.targetTitle}]]</span>
                    <span className="entity-meta">
                      {" "}
                      from {u.sourceTitle}
                    </span>
                    <button
                      type="button"
                      className="btn secondary"
                      onClick={() =>
                        void api.knowledge
                          .define({
                            term: u.targetTitle,
                            sourceNoteId: u.sourceNoteId,
                          })
                          .then(() =>
                            api.knowledge.graph(
                              focus ? { focus } : undefined,
                            ),
                          )
                          .then(setData)
                      }
                    >
                      Define
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

/** Simple readable neighborhood map — not a hairball. */
function KnowledgeMapCanvas({
  data,
  selectedId,
  onSelect,
}: {
  data: KnowledgeGraph;
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const layout = useMemo(() => {
    const nodes = data.nodes.slice(0, 40);
    const n = Math.max(nodes.length, 1);
    const cx = 320;
    const cy = 220;
    const r = Math.min(160, 40 + n * 8);
    return nodes.map((node, i) => {
      const angle = (i / n) * Math.PI * 2 - Math.PI / 2;
      return {
        ...node,
        x: cx + Math.cos(angle) * r,
        y: cy + Math.sin(angle) * r,
      };
    });
  }, [data.nodes]);

  const byId = useMemo(
    () => new Map(layout.map((n) => [n.id, n])),
    [layout],
  );

  const edges = data.edges.filter(
    (e) => e.targetNoteId && byId.has(e.sourceNoteId) && byId.has(e.targetNoteId),
  );

  return (
    <div className="knowledge-map panel">
      <svg viewBox="0 0 640 440" className="knowledge-svg" role="img">
        <title>Knowledge map</title>
        {edges.map((e) => {
          const a = byId.get(e.sourceNoteId)!;
          const b = byId.get(e.targetNoteId!)!;
          return (
            <line
              key={e.id}
              x1={a.x}
              y1={a.y}
              x2={b.x}
              y2={b.y}
              className="knowledge-edge"
            />
          );
        })}
        {layout.map((n) => (
          <g
            key={n.id}
            className={
              n.id === selectedId
                ? "knowledge-svg-node active"
                : "knowledge-svg-node"
            }
            transform={`translate(${n.x}, ${n.y})`}
            onClick={() => onSelect(n.id)}
            style={{ cursor: "pointer" }}
          >
            <circle r={18} />
            <text y={36} textAnchor="middle">
              {n.title.length > 18 ? `${n.title.slice(0, 16)}…` : n.title}
            </text>
          </g>
        ))}
      </svg>
      <p className="entity-meta">
        Click a node to focus. Showing up to 40 linked concepts.
      </p>
    </div>
  );
}
