import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";

export type SlashCommandId = "define" | "link" | "see" | "map" | "card";

export type SlashCommand = {
  id: SlashCommandId;
  label: string;
  hint: string;
  example: string;
};

const KNOWLEDGE_COMMANDS: SlashCommand[] = [
  {
    id: "define",
    label: "Define a term",
    hint: "Create a definition note and insert a link",
    example: "/define Photosynthesis — how plants make food",
  },
  {
    id: "link",
    label: "Link to a note",
    hint: "Insert [[Note title]] with search",
    example: "/link",
  },
  {
    id: "see",
    label: "See also",
    hint: "Add a related idea (creates a stub if needed)",
    example: "/see Related topic",
  },
  {
    id: "map",
    label: "Open knowledge map",
    hint: "Browse how ideas connect",
    example: "/map",
  },
];

const FLASHCARD_COMMAND: SlashCommand = {
  id: "card",
  label: "Make flashcard",
  hint: "Create a spaced-repetition card from selection or prompt",
  example: "/card",
};

export type SlashAction =
  | { type: "define"; term: string; definition?: string }
  | { type: "link"; title: string }
  | { type: "see"; title: string }
  | { type: "map" }
  | { type: "card" }
  | { type: "cancel" };

type Props = {
  open: boolean;
  query: string;
  suggestions: { id: string; title: string }[];
  onQueryChange: (q: string) => void;
  onAction: (action: SlashAction) => void;
  onClose: () => void;
  knowledgeEnabled?: boolean;
  flashcardsEnabled?: boolean;
};

/**
 * Friendly slash palette for Knowledge Graph.
 * Step 1: pick a command. Step 2: fill term / pick note (plain language, not cryptic).
 */
export default function KnowledgeSlashMenu({
  open,
  query,
  suggestions,
  onQueryChange,
  onAction,
  onClose,
  knowledgeEnabled = true,
  flashcardsEnabled = false,
}: Props) {
  const [step, setStep] = useState<"pick" | "define" | "link" | "see">("pick");
  const [term, setTerm] = useState("");
  const [definition, setDefinition] = useState("");
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const commands = useMemo(() => {
    const list: SlashCommand[] = [];
    if (knowledgeEnabled) list.push(...KNOWLEDGE_COMMANDS);
    if (flashcardsEnabled) list.push(FLASHCARD_COMMAND);
    return list;
  }, [knowledgeEnabled, flashcardsEnabled]);

  const filtered = useMemo(() => {
    const q = query.replace(/^\//, "").trim().toLowerCase();
    if (!q || step !== "pick") return commands;
    return commands.filter(
      (c) =>
        c.id.startsWith(q) ||
        c.label.toLowerCase().includes(q) ||
        q.startsWith(c.id),
    );
  }, [query, step, commands]);

  useEffect(() => {
    if (!open) {
      setStep("pick");
      setTerm("");
      setDefinition("");
      setActive(0);
      return;
    }
    // Parse "/define Foo — bar" quickly
    const raw = query.replace(/^\//, "");
    const m = /^(define|link|see|map|card)\b\s*(.*)$/i.exec(raw);
    if (m) {
      const cmd = m[1]!.toLowerCase() as SlashCommandId;
      const rest = m[2] ?? "";
      if (cmd === "map" && !rest.trim() && knowledgeEnabled) {
        onAction({ type: "map" });
        return;
      }
      if (cmd === "card" && flashcardsEnabled) {
        onAction({ type: "card" });
        return;
      }
      if (cmd === "define" && knowledgeEnabled) {
        setStep("define");
        const parts = rest.split(/\s+[—–-]\s+|\s+--\s+/);
        setTerm(parts[0]?.trim() ?? "");
        setDefinition(parts[1]?.trim() ?? "");
      } else if (cmd === "link" && knowledgeEnabled) {
        setStep("link");
        onQueryChange(rest);
      } else if (cmd === "see" && knowledgeEnabled) {
        setStep("see");
        setTerm(rest.trim());
        onQueryChange(rest);
      }
    }
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setActive(0);
  }, [step, filtered.length, suggestions.length]);

  if (!open) return null;

  function submitDefine() {
    if (!term.trim()) return;
    onAction({
      type: "define",
      term: term.trim(),
      definition: definition.trim() || undefined,
    });
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      onAction({ type: "cancel" });
      onClose();
      return;
    }
    if (step === "pick") {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setActive((i) => Math.min(i + 1, filtered.length - 1));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActive((i) => Math.max(i - 1, 0));
      } else if (e.key === "Enter") {
        e.preventDefault();
        const cmd = filtered[active];
        if (!cmd) return;
        if (cmd.id === "map") onAction({ type: "map" });
        else if (cmd.id === "card") onAction({ type: "card" });
        else if (cmd.id === "define") setStep("define");
        else if (cmd.id === "link") setStep("link");
        else if (cmd.id === "see") setStep("see");
      }
      return;
    }
    if (step === "link" || step === "see") {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setActive((i) => Math.min(i + 1, Math.max(suggestions.length - 1, 0)));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActive((i) => Math.max(i - 1, 0));
      } else if (e.key === "Enter") {
        e.preventDefault();
        const s = suggestions[active];
        if (s) {
          onAction({
            type: step === "link" ? "link" : "see",
            title: s.title,
          });
        } else if (step === "see" && term.trim()) {
          onAction({ type: "see", title: term.trim() });
        } else if (step === "link" && term.trim()) {
          onAction({ type: "link", title: term.trim() });
        }
      }
    }
    if (step === "define" && e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      submitDefine();
    }
  }

  const headTitle =
    !knowledgeEnabled && flashcardsEnabled
      ? "Note commands"
      : "Knowledge commands";

  return (
    <div
      className="slash-menu"
      role="dialog"
      aria-label={headTitle}
      onKeyDown={onKeyDown}
    >
      <div className="slash-menu-head">
        {step === "pick" && (
          <>
            <strong>{headTitle}</strong>
            <span>Type to filter · Enter to choose · Esc to close</span>
          </>
        )}
        {step === "define" && (
          <>
            <strong>Define a term</strong>
            <span>Creates a note and inserts [[Term]]</span>
          </>
        )}
        {step === "link" && (
          <>
            <strong>Link to a note</strong>
            <span>Search existing notes</span>
          </>
        )}
        {step === "see" && (
          <>
            <strong>See also</strong>
            <span>Pick or type a related idea</span>
          </>
        )}
      </div>

      {step === "pick" && (
        <ul className="slash-menu-list">
          {filtered.map((cmd, i) => (
            <li key={cmd.id}>
              <button
                type="button"
                className={i === active ? "active" : undefined}
                onMouseEnter={() => setActive(i)}
                onClick={() => {
                  if (cmd.id === "map") onAction({ type: "map" });
                  else if (cmd.id === "card") onAction({ type: "card" });
                  else setStep(cmd.id as "define" | "link" | "see");
                }}
              >
                <span className="slash-cmd">/{cmd.id}</span>
                <span className="slash-label">{cmd.label}</span>
                <span className="slash-hint">{cmd.hint}</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {step === "define" && (
        <div className="slash-form" onKeyDown={onKeyDown}>
          <label>
            Term
            <input
              ref={inputRef}
              className="input"
              value={term}
              onChange={(e) => setTerm(e.target.value)}
              placeholder="e.g. Photosynthesis"
            />
          </label>
          <label>
            Short definition (optional)
            <textarea
              className="input"
              rows={3}
              value={definition}
              onChange={(e) => setDefinition(e.target.value)}
              placeholder="One or two sentences…"
            />
          </label>
          <div className="slash-form-actions">
            <button
              type="button"
              className="btn secondary"
              onClick={() => setStep("pick")}
            >
              Back
            </button>
            <button
              type="button"
              className="btn"
              disabled={!term.trim()}
              onClick={submitDefine}
            >
              Define & link
            </button>
          </div>
        </div>
      )}

      {(step === "link" || step === "see") && (
        <div className="slash-form" onKeyDown={onKeyDown}>
          <input
            ref={inputRef}
            className="input"
            value={step === "see" ? term : query}
            onChange={(e) => {
              const v = e.target.value;
              if (step === "see") setTerm(v);
              onQueryChange(v);
            }}
            placeholder={
              step === "link" ? "Search notes…" : "Related idea…"
            }
          />
          <ul className="slash-menu-list">
            {suggestions.map((s, i) => (
              <li key={s.id}>
                <button
                  type="button"
                  className={i === active ? "active" : undefined}
                  onMouseEnter={() => setActive(i)}
                  onClick={() =>
                    onAction({
                      type: step === "link" ? "link" : "see",
                      title: s.title,
                    })
                  }
                >
                  <span className="slash-label">{s.title}</span>
                </button>
              </li>
            ))}
            {suggestions.length === 0 && (
              <li className="slash-empty">
                {step === "see"
                  ? "Press Enter to create this idea"
                  : "No matching notes"}
              </li>
            )}
          </ul>
          <div className="slash-form-actions">
            <button
              type="button"
              className="btn secondary"
              onClick={() => setStep("pick")}
            >
              Back
            </button>
            {step === "see" && (
              <button
                type="button"
                className="btn"
                disabled={!term.trim()}
                onClick={() => onAction({ type: "see", title: term.trim() })}
              >
                Add see also
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/** Detect an open slash trigger in a textarea value near the caret. */
export function detectSlashTrigger(
  value: string,
  caret: number,
): { start: number; query: string } | null {
  const before = value.slice(0, caret);
  const match = /(^|\s|\n)\/([^\n]*)$/.exec(before);
  if (!match) return null;
  const start = caret - match[0].length + (match[1] ? match[1].length : 0);
  return { start, query: `/${match[2] ?? ""}` };
}

export function replaceSlashRange(
  value: string,
  start: number,
  caret: number,
  insertion: string,
): { value: string; caret: number } {
  const next = value.slice(0, start) + insertion + value.slice(caret);
  return { value: next, caret: start + insertion.length };
}
