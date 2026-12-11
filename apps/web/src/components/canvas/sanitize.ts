/**
 * Whitelist sanitizer for canvas rich text. Runs on paste and on load, so a
 * pasted web page (or a tampered stored page) can never inject script,
 * event handlers or javascript: URLs into the contentEditable surface.
 */

const ALLOWED_TAGS = new Set([
  "P", "DIV", "SPAN", "BR", "B", "STRONG", "I", "EM", "U", "S", "STRIKE", "DEL",
  "SUB", "SUP", "MARK", "A", "UL", "OL", "LI", "H1", "H2", "H3", "H4", "H5", "H6",
  "BLOCKQUOTE", "PRE", "CODE", "TABLE", "THEAD", "TBODY", "TFOOT", "TR", "TD", "TH",
  "COLGROUP", "COL", "FONT", "IMG", "HR", "CITE", "SMALL", "INPUT",
]);

/** Elements whose whole subtree is dropped. */
const DROP_TAGS = new Set([
  "SCRIPT", "STYLE", "IFRAME", "OBJECT", "EMBED", "LINK", "META", "TITLE",
  "NOSCRIPT", "TEMPLATE", "SVG", "MATH", "FORM", "BUTTON", "SELECT", "TEXTAREA",
  "VIDEO", "AUDIO", "SOURCE", "CANVAS", "HEAD",
]);

const ALLOWED_ATTRS = new Set([
  "style", "href", "title", "data-tag", "data-checked", "data-task-id",
  "data-wiki", "data-note-id", "colspan", "rowspan", "src", "alt", "width",
  "height", "color", "face", "size", "start", "type", "checked",
]);

const ALLOWED_STYLE = new Set([
  "color", "background-color", "background", "font-size", "font-family",
  "font-weight", "font-style", "text-decoration", "text-decoration-line",
  "text-align", "margin-left", "padding-left", "vertical-align", "width",
  "border", "border-collapse", "list-style-type", "white-space",
]);

function safeUrl(url: string, forImage: boolean): string | null {
  const u = url.trim();
  if (forImage) {
    if (/^data:image\/(png|jpe?g|gif|webp|avif|bmp);base64,/i.test(u)) return u;
    if (/^https:\/\//i.test(u)) return u;
    return null;
  }
  if (/^(https?:|mailto:|tel:)/i.test(u)) return u;
  if (/^\/notes\/[\w-]+$/.test(u)) return u;
  if (u.startsWith("#")) return u;
  return null;
}

function cleanStyle(style: string): string {
  const out: string[] = [];
  for (const decl of style.split(";")) {
    const idx = decl.indexOf(":");
    if (idx < 0) continue;
    const prop = decl.slice(0, idx).trim().toLowerCase();
    const val = decl.slice(idx + 1).trim();
    if (!ALLOWED_STYLE.has(prop)) continue;
    if (/url\s*\(|expression\s*\(|javascript:|@import/i.test(val)) continue;
    out.push(`${prop}: ${val}`);
  }
  return out.join("; ");
}

function cleanNode(node: Node, doc: Document) {
  const children = Array.from(node.childNodes);
  for (const child of children) {
    if (child.nodeType === Node.COMMENT_NODE) {
      child.remove();
      continue;
    }
    if (child.nodeType !== Node.ELEMENT_NODE) continue;
    const el = child as Element;
    const tag = el.tagName.toUpperCase();
    if (DROP_TAGS.has(tag)) {
      el.remove();
      continue;
    }
    if (!ALLOWED_TAGS.has(tag)) {
      // Unwrap: keep the text, drop the element.
      cleanNode(el, doc);
      const frag = doc.createDocumentFragment();
      while (el.firstChild) frag.appendChild(el.firstChild);
      el.replaceWith(frag);
      continue;
    }
    if (tag === "INPUT" && (el as HTMLInputElement).type !== "checkbox") {
      el.remove();
      continue;
    }
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      if (!ALLOWED_ATTRS.has(name)) {
        el.removeAttribute(attr.name);
        continue;
      }
      if (name === "style") {
        const cleaned = cleanStyle(attr.value);
        if (cleaned) el.setAttribute("style", cleaned);
        else el.removeAttribute("style");
      } else if (name === "href") {
        const ok = safeUrl(attr.value, false);
        if (ok) el.setAttribute("href", ok);
        else el.removeAttribute("href");
      } else if (name === "src") {
        const ok = tag === "IMG" ? safeUrl(attr.value, true) : null;
        if (ok) el.setAttribute("src", ok);
        else el.removeAttribute("src");
      }
    }
    if (tag === "A") el.setAttribute("rel", "noopener noreferrer");
    if (tag === "IMG" && !el.getAttribute("src")) {
      el.remove();
      continue;
    }
    cleanNode(el, doc);
  }
}

export function sanitizeHtml(html: string): string {
  if (!html) return "";
  const doc = new DOMParser().parseFromString(
    `<!doctype html><body>${html}</body>`,
    "text/html",
  );
  cleanNode(doc.body, doc);
  return doc.body.innerHTML;
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Plain pasted text → paragraphs. */
export function textToHtml(text: string): string {
  return text
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => `<div>${line ? escapeHtml(line) : "<br>"}</div>`)
    .join("");
}
