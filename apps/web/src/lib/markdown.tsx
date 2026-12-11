import type { ReactNode } from "react";
import katex from "katex";
import "katex/dist/katex.min.css";

const WIKI_RE = /\[\[([^\]]+)\]\]/g;

function renderTex(tex: string, displayMode: boolean): string {
  return katex.renderToString(tex, {
    throwOnError: false,
    displayMode,
    output: "html",
    trust: false,
  });
}

function MathNode({
  tex,
  display,
  nodeKey,
}: {
  tex: string;
  display: boolean;
  nodeKey: string;
}): ReactNode {
  return (
    <span
      key={nodeKey}
      className={display ? "md-math md-math-display" : "md-math md-math-inline"}
      dangerouslySetInnerHTML={{ __html: renderTex(tex, display) }}
    />
  );
}

type MarkdownPreviewOptions = {
  renderExcalidraw?: (sceneJson: string, index: number) => ReactNode;
};

/** Escape HTML then lightly render markdown + wiki links for note preview. */
export function renderMarkdownPreview(
  source: string,
  options: MarkdownPreviewOptions = {},
): ReactNode[] {
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  const nodes: ReactNode[] = [];
  let i = 0;
  let inCode = false;
  let codeBuf: string[] = [];
  let codeLanguage = "";
  let excalidrawIndex = 0;

  while (i < lines.length) {
    const line = lines[i]!;

    if (line.trimStart().startsWith("```")) {
      if (inCode) {
        const code = codeBuf.join("\n");
        if (codeLanguage === "excalidraw" && options.renderExcalidraw) {
          nodes.push(options.renderExcalidraw(code, excalidrawIndex++));
        } else {
          nodes.push(
            <pre className="md-pre" key={`pre-${i}`}>
              <code>{code}</code>
            </pre>,
          );
        }
        codeBuf = [];
        codeLanguage = "";
        inCode = false;
      } else {
        inCode = true;
        codeLanguage = line.trim().slice(3).trim().toLowerCase();
      }
      i += 1;
      continue;
    }
    if (inCode) {
      codeBuf.push(line);
      i += 1;
      continue;
    }

    const display = consumeDisplayMath(lines, i);
    if (display) {
      nodes.push(
        <div className="md-math-block" key={`math-${i}`}>
          <MathNode tex={display.tex} display nodeKey={`mathn-${i}`} />
        </div>,
      );
      i = display.next;
      continue;
    }

    if (/^\s*---+\s*$/.test(line)) {
      nodes.push(<hr className="md-hr" key={`hr-${i}`} />);
      i += 1;
      continue;
    }

    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      const level = heading[1]!.length;
      const Tag = `h${level}` as "h1" | "h2" | "h3" | "h4" | "h5" | "h6";
      nodes.push(
        <Tag className={`md-h md-h${level}`} key={`h-${i}`}>
          {renderInline(heading[2]!)}
        </Tag>,
      );
      i += 1;
      continue;
    }

    const quote = /^>\s?(.*)$/.exec(line);
    if (quote) {
      nodes.push(
        <blockquote className="md-quote" key={`q-${i}`}>
          {renderInline(quote[1]!)}
        </blockquote>,
      );
      i += 1;
      continue;
    }

    const checkbox = /^[-*]\s+\[([ xX])\]\s+(.*)$/.exec(line);
    if (checkbox) {
      const items: ReactNode[] = [];
      while (i < lines.length) {
        const m = /^[-*]\s+\[([ xX])\]\s+(.*)$/.exec(lines[i]!);
        if (!m) break;
        const checked = m[1]!.toLowerCase() === "x";
        items.push(
          <li
            className={checked ? "md-check md-check-done" : "md-check"}
            key={`chk-${i}`}
          >
            <input type="checkbox" disabled checked={checked} readOnly />
            <span className="md-check-text">{renderInline(m[2]!)}</span>
          </li>,
        );
        i += 1;
      }
      nodes.push(
        <ul className="md-list md-checklist" key={`ulc-${i}`}>
          {items}
        </ul>,
      );
      continue;
    }

    const ul = /^[-*]\s+(.*)$/.exec(line);
    if (ul) {
      const items: ReactNode[] = [];
      while (i < lines.length) {
        const m = /^[-*]\s+(.*)$/.exec(lines[i]!);
        if (!m) break;
        if (/^[-*]\s+\[[ xX]\]\s+/.test(lines[i]!)) break;
        items.push(<li key={`uli-${i}`}>{renderInline(m[1]!)}</li>);
        i += 1;
      }
      nodes.push(
        <ul className="md-list" key={`ul-${i}`}>
          {items}
        </ul>,
      );
      continue;
    }

    const ol = /^(\d+)\.\s+(.*)$/.exec(line);
    if (ol) {
      const items: ReactNode[] = [];
      while (i < lines.length) {
        const m = /^(\d+)\.\s+(.*)$/.exec(lines[i]!);
        if (!m) break;
        items.push(<li key={`oli-${i}`}>{renderInline(m[2]!)}</li>);
        i += 1;
      }
      nodes.push(
        <ol className="md-list" key={`ol-${i}`}>
          {items}
        </ol>,
      );
      continue;
    }

    if (line.trim() === "") {
      nodes.push(<div className="md-blank" key={`b-${i}`} />);
      i += 1;
      continue;
    }

    nodes.push(
      <p className="md-p" key={`p-${i}`}>
        {renderInline(line)}
      </p>,
    );
    i += 1;
  }

  if (inCode && codeBuf.length) {
    nodes.push(
      <pre className="md-pre" key="pre-end">
        <code>{codeBuf.join("\n")}</code>
      </pre>,
    );
  }

  return nodes;
}

function consumeDisplayMath(
  lines: string[],
  start: number,
): { tex: string; next: number } | null {
  const line = lines[start] ?? "";
  const trimmed = line.trim();
  const oneDollar = /^\$\$([\s\S]+?)\$\$$/.exec(trimmed);
  if (oneDollar && !trimmed.slice(2, -2).includes("\n")) {
    const inner = oneDollar[1]!.trim();
    if (inner) return { tex: inner, next: start + 1 };
  }
  const oneBracket = /^\\\[([\s\S]+?)\\\]$/.exec(trimmed);
  if (oneBracket) {
    const inner = oneBracket[1]!.trim();
    if (inner) return { tex: inner, next: start + 1 };
  }
  if (trimmed === "$$") {
    const buf: string[] = [];
    let j = start + 1;
    while (j < lines.length && lines[j]!.trim() !== "$$") {
      buf.push(lines[j]!);
      j += 1;
    }
    if (j < lines.length && lines[j]!.trim() === "$$") {
      return { tex: buf.join("\n").trim(), next: j + 1 };
    }
  }
  if (trimmed === "\\[") {
    const buf: string[] = [];
    let j = start + 1;
    while (j < lines.length && lines[j]!.trim() !== "\\]") {
      buf.push(lines[j]!);
      j += 1;
    }
    if (j < lines.length && lines[j]!.trim() === "\\]") {
      return { tex: buf.join("\n").trim(), next: j + 1 };
    }
  }
  return null;
}

function renderInline(text: string): ReactNode[] {
  const parts: ReactNode[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  const re = new RegExp(WIKI_RE.source, "g");
  let key = 0;

  while ((m = re.exec(text)) !== null) {
    if (m.index > last) {
      parts.push(formatInlineChunk(text.slice(last, m.index), key++));
    }
    parts.push(
      <span className="wiki-link" key={`w-${key++}`}>
        [[{m[1]}]]
      </span>,
    );
    last = m.index + m[0].length;
  }
  if (last < text.length) {
    parts.push(formatInlineChunk(text.slice(last), key++));
  }
  return parts;
}

function formatInlineChunk(chunk: string, key: number): ReactNode {
  const mathBits = splitInlineMath(chunk);
  if (mathBits.some((b) => b.kind !== "text")) {
    const pieces: ReactNode[] = [];
    mathBits.forEach((bit, idx) => {
      if (bit.kind === "text") {
        pieces.push(formatStyledChunk(bit.value, `${key}-t${idx}`));
      } else {
        pieces.push(
          <MathNode
            key={`${key}-m${idx}`}
            tex={bit.value}
            display={false}
            nodeKey={`${key}-m${idx}`}
          />,
        );
      }
    });
    return <span key={key}>{pieces}</span>;
  }
  return formatStyledChunk(chunk, key);
}

/** Split `$…$` and `\(...\)` without treating `$10 and $20` as math. */
export function splitInlineMath(
  chunk: string,
): { kind: "text" | "math"; value: string }[] {
  const out: { kind: "text" | "math"; value: string }[] = [];
  let i = 0;
  let text = "";
  const flush = () => {
    if (text) {
      out.push({ kind: "text", value: text });
      text = "";
    }
  };
  while (i < chunk.length) {
    if (chunk[i] === "`") {
      const close = chunk.indexOf("`", i + 1);
      if (close < 0) {
        text += chunk.slice(i);
        break;
      }
      text += chunk.slice(i, close + 1);
      i = close + 1;
      continue;
    }
    if (chunk.startsWith("\\(", i)) {
      const close = chunk.indexOf("\\)", i + 2);
      if (close >= 0) {
        flush();
        out.push({ kind: "math", value: chunk.slice(i + 2, close).trim() });
        i = close + 2;
        continue;
      }
    }
    if (chunk[i] === "$" && chunk[i + 1] !== "$") {
      const next = findInlineDollarClose(chunk, i + 1);
      if (next >= 0) {
        flush();
        out.push({ kind: "math", value: chunk.slice(i + 1, next) });
        i = next + 1;
        continue;
      }
    }
    text += chunk[i];
    i += 1;
  }
  flush();
  return out.length ? out : [{ kind: "text", value: chunk }];
}

function findInlineDollarClose(chunk: string, from: number): number {
  // Opening `$` must not be followed by whitespace.
  if (from >= chunk.length || /\s/.test(chunk[from]!)) return -1;
  for (let j = from; j < chunk.length; j++) {
    if (chunk[j] === "`") {
      const closeTick = chunk.indexOf("`", j + 1);
      if (closeTick < 0) return -1;
      j = closeTick;
      continue;
    }
    if (chunk[j] === "$" && chunk[j - 1] !== "\\") {
      // Closing `$` must not be preceded by whitespace, or followed by a digit.
      if (/\s/.test(chunk[j - 1]!)) continue;
      if (j + 1 < chunk.length && /\d/.test(chunk[j + 1]!)) continue;
      if (j === from) continue;
      return j;
    }
  }
  return -1;
}

function formatStyledChunk(chunk: string, key: number | string): ReactNode {
  const segments: ReactNode[] = [];
  const tokenRe =
    /(\*\*[^*]+\*\*|__[^_]+__|\*[^*]+\*|_[^_]+_|`[^`]+`|\[[^\]]+\]\([^)]+\))/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = tokenRe.exec(chunk)) !== null) {
    if (m.index > last) segments.push(chunk.slice(last, m.index));
    const tok = m[0];
    if (tok.startsWith("**") || tok.startsWith("__")) {
      segments.push(
        <strong key={`${key}-b-${i++}`}>{tok.slice(2, -2)}</strong>,
      );
    } else if (tok.startsWith("*") || tok.startsWith("_")) {
      segments.push(<em key={`${key}-i-${i++}`}>{tok.slice(1, -1)}</em>);
    } else if (tok.startsWith("`")) {
      segments.push(<code key={`${key}-c-${i++}`}>{tok.slice(1, -1)}</code>);
    } else if (tok.startsWith("[")) {
      const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(tok);
      // Only web, mail and in-app links; never javascript:/data: URLs.
      if (link && !/^(https?:|mailto:|\/|#)/i.test(link[2]!.trim())) {
        segments.push(link[1]!);
      } else if (link) {
        segments.push(
          <a
            key={`${key}-a-${i++}`}
            href={link[2]}
            target="_blank"
            rel="noreferrer"
          >
            {link[1]}
          </a>,
        );
      } else {
        segments.push(tok);
      }
    } else {
      segments.push(tok);
    }
    last = m.index + tok.length;
  }
  if (last < chunk.length) segments.push(chunk.slice(last));
  return <span key={key}>{segments}</span>;
}

export function listWikiLinks(content: string): string[] {
  const titles = new Set<string>();
  let m: RegExpExecArray | null;
  const re = new RegExp(WIKI_RE.source, "g");
  while ((m = re.exec(content)) !== null) {
    titles.add(m[1].trim());
  }
  return [...titles];
}

export type MdSnippet =
  | { kind: "wrap"; before: string; after: string }
  | { kind: "linePrefix"; prefix: string }
  | { kind: "insert"; text: string };

/** Apply a markdown snippet around the current textarea selection. */
export function applyMdSnippet(
  value: string,
  start: number,
  end: number,
  snippet: MdSnippet,
): { value: string; selectionStart: number; selectionEnd: number } {
  const selected = value.slice(start, end);
  if (snippet.kind === "insert") {
    const next = value.slice(0, start) + snippet.text + value.slice(end);
    const caret = start + snippet.text.length;
    return { value: next, selectionStart: caret, selectionEnd: caret };
  }
  if (snippet.kind === "wrap") {
    const next =
      value.slice(0, start) +
      snippet.before +
      selected +
      snippet.after +
      value.slice(end);
    return {
      value: next,
      selectionStart: start + snippet.before.length,
      selectionEnd: start + snippet.before.length + selected.length,
    };
  }
  // linePrefix
  const lineStart = value.lastIndexOf("\n", start - 1) + 1;
  const lineEndIdx = value.indexOf("\n", end);
  const lineEnd = lineEndIdx === -1 ? value.length : lineEndIdx;
  const block = value.slice(lineStart, lineEnd);
  const prefixed = block
    .split("\n")
    .map((l) => (l.startsWith(snippet.prefix) ? l : `${snippet.prefix}${l}`))
    .join("\n");
  const next = value.slice(0, lineStart) + prefixed + value.slice(lineEnd);
  return {
    value: next,
    selectionStart: lineStart,
    selectionEnd: lineStart + prefixed.length,
  };
}
