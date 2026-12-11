import { useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { HELP_ARTICLES, type HelpArticle } from "@dms/shared";

const CATEGORY_ORDER = [
  "Getting Started",
  "Tasks",
  "Calendar & Planner",
  "Projects & Goals",
  "Notes",
  "Reminders & Notifications",
  "Work & Time",
  "Collaboration & AI",
  "Modules & Settings",
  "Account & Sync",
  "Shortcuts & Search",
] as const;

function categoryRank(cat: string | undefined): number {
  if (!cat) return 999;
  const i = CATEGORY_ORDER.indexOf(cat as (typeof CATEGORY_ORDER)[number]);
  return i === -1 ? 900 : i;
}

function articleHaystack(a: HelpArticle): string {
  return [a.title, a.summary, a.keywords, a.category ?? "", a.id, ...(a.steps ?? []), ...(a.notes ?? [])]
    .join(" ")
    .toLowerCase();
}

export default function HelpPage() {
  const location = useLocation();
  const [q, setQ] = useState("");
  const [activeCat, setActiveCat] = useState<string>("All");

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const a of HELP_ARTICLES) if (a.category) set.add(a.category);
    const ordered = [...set].sort((a, b) => categoryRank(a) - categoryRank(b));
    return ["All", ...ordered];
  }, []);

  const filtered = useMemo(() => {
    let rows = HELP_ARTICLES;
    if (activeCat !== "All") rows = rows.filter((a) => a.category === activeCat);
    const needle = q.trim().toLowerCase();
    if (!needle) return rows;
    const words = needle.split(/\s+/).filter(Boolean);
    return rows.filter((a) => {
      const hay = articleHaystack(a);
      if (hay.includes(needle)) return true;
      return words.every((w) => hay.includes(w));
    });
  }, [q, activeCat]);

  const grouped = useMemo(() => {
    const map = new Map<string, HelpArticle[]>();
    for (const a of filtered) {
      const cat = a.category ?? "Other";
      if (!map.has(cat)) map.set(cat, []);
      map.get(cat)!.push(a);
    }
    // order groups by CATEGORY_ORDER
    return [...map.entries()].sort((a, b) => categoryRank(a[0]) - categoryRank(b[0]));
  }, [filtered]);

  useEffect(() => {
    const id = location.hash.replace(/^#/, "").trim();
    if (!id) return;
    const timer = window.setTimeout(() => {
      const el = document.getElementById(id);
      if (!el) return;
      el.scrollIntoView({ block: "start", behavior: "smooth" });
      el.classList.add("settings-search-flash");
      window.setTimeout(() => el.classList.remove("settings-search-flash"), 1600);
    }, 50);
    return () => window.clearTimeout(timer);
  }, [location.hash]);

  return (
    <article className="legal-page help-page">
      <header className="legal-header">
        <p className="legal-brand">
          <Link to="/">DMS Planner</Link>
        </p>
        <h1>Help</h1>
        <p className="legal-meta">
          {HELP_ARTICLES.length} articles · Press <kbd>/</kbd> to search tasks, notes, settings, and this help · Click a topic to jump.
        </p>
        <div className="help-controls">
          <input
            className="input help-search-input"
            placeholder="Filter help… (e.g. calendar, work, flashcard)"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label="Filter help articles"
          />
          <div className="help-category-pills" role="tablist" aria-label="Filter by category">
            {categories.map((c) => (
              <button
                key={c}
                type="button"
                role="tab"
                aria-selected={activeCat === c}
                className={activeCat === c ? "help-pill active" : "help-pill"}
                onClick={() => setActiveCat(c)}
              >
                {c}
              </button>
            ))}
          </div>
          {(q || activeCat !== "All") && (
            <div className="help-filter-meta">
              Showing {filtered.length} of {HELP_ARTICLES.length}
              {q ? (
                <>
                  {" "}
                  for “{q}”{" "}
                  <button type="button" className="btn ghost" onClick={() => setQ("")}>
                    Clear
                  </button>
                </>
              ) : null}
            </div>
          )}
        </div>
      </header>

      <nav className="help-toc" aria-label="Help topics">
        {grouped.map(([cat, articles]) => (
          <div key={cat} className="help-toc-group">
            <div className="help-toc-cat">{cat}</div>
            {articles.map((article) => (
              <a key={article.id} href={`#${article.id}`}>
                {article.title}
              </a>
            ))}
          </div>
        ))}
      </nav>

      {filtered.length === 0 ? (
        <div className="empty">No articles match “{q}”{activeCat !== "All" ? ` in ${activeCat}` : ""}.</div>
      ) : (
        <div className="legal-body">
          {grouped.map(([cat, articles]) => (
            <div key={cat} className="help-category-section">
              <h2 className="help-category-heading">{cat}</h2>
              {articles.map((article) => (
                <section key={article.id} id={article.id} className="help-article">
                  <h3>{article.title}</h3>
                  <p className="help-summary">{article.summary}</p>
                  {article.steps && article.steps.length > 0 ? (
                    <ol>
                      {article.steps.map((step) => (
                        <li key={step}>{step}</li>
                      ))}
                    </ol>
                  ) : null}
                  {article.notes?.map((note) => (
                    <p key={note} className="help-note">
                      {note}
                    </p>
                  ))}
                  <p className="help-article-meta">
                    <a href={`#${article.id}`} className="help-anchor" title="Copy link to this article">
                      #{article.id}
                    </a>
                    {article.category ? <span className="help-badge">{article.category}</span> : null}
                  </p>
                </section>
              ))}
            </div>
          ))}
        </div>
      )}
    </article>
  );
}
