/**
 * Rich-text helpers for canvas text containers. Uses execCommand — deprecated
 * on paper, but it is still the only cross-browser way to get native undo for
 * formatting inside contentEditable.
 */

let savedRange: Range | null = null;

export function textRootOf(node: Node | null): HTMLElement | null {
  let n: Node | null = node;
  while (n) {
    if (n instanceof HTMLElement && n.classList.contains("cv-text")) return n;
    n = n.parentNode;
  }
  return null;
}

/** Remember the caret whenever it is inside a canvas text box. */
export function trackSelection() {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return;
  const r = sel.getRangeAt(0);
  if (textRootOf(r.startContainer)) savedRange = r.cloneRange();
}

export function getSavedRange(): Range | null {
  if (savedRange && !savedRange.startContainer.isConnected) savedRange = null;
  return savedRange;
}

export function clearSavedRange() {
  savedRange = null;
}

/** Re-focus the last text box and restore its selection. Returns its root. */
export function restoreSelection(): HTMLElement | null {
  const r = getSavedRange();
  if (!r) return null;
  const root = textRootOf(r.startContainer);
  if (!root) return null;
  if (document.activeElement !== root) root.focus({ preventScroll: true });
  const sel = window.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(r);
  return root;
}

export function exec(cmd: string, value?: string): HTMLElement | null {
  const root = restoreSelection();
  if (!root) return null;
  document.execCommand("styleWithCSS", false, "true");
  document.execCommand(cmd, false, value);
  trackSelection();
  return root;
}

export function applyFontSize(px: number): HTMLElement | null {
  const root = restoreSelection();
  if (!root) return null;
  document.execCommand("styleWithCSS", false, "false");
  document.execCommand("fontSize", false, "7");
  for (const f of Array.from(root.querySelectorAll('font[size="7"]'))) {
    const span = document.createElement("span");
    span.style.fontSize = `${px}pt`;
    while (f.firstChild) span.appendChild(f.firstChild);
    f.replaceWith(span);
  }
  // Chrome may emit spans with font-size: xxx-large instead of <font>.
  for (const s of Array.from(root.querySelectorAll<HTMLElement>("span"))) {
    if (s.style.fontSize === "xxx-large" || s.style.fontSize === "-webkit-xxx-large") {
      s.style.fontSize = `${px}pt`;
    }
  }
  trackSelection();
  return root;
}

export function applyFontFamily(family: string): HTMLElement | null {
  return exec("fontName", family);
}

const BLOCK_SEL = "div,p,li,h1,h2,h3,h4,h5,h6,blockquote,pre,td,th";

/** The block element holding the caret (creating one if text sits in the root). */
export function currentBlock(): { root: HTMLElement; block: HTMLElement } | null {
  const r = getSavedRange();
  if (!r) return null;
  const root = textRootOf(r.startContainer);
  if (!root) return null;
  let node: Node | null = r.startContainer;
  if (node.nodeType === Node.TEXT_NODE) node = node.parentNode;
  let block = (node as Element | null)?.closest?.(BLOCK_SEL) as HTMLElement | null;
  if (!block || !root.contains(block) || block === root) {
    restoreSelection();
    document.execCommand("formatBlock", false, "div");
    trackSelection();
    const r2 = getSavedRange();
    let n2: Node | null = r2?.startContainer ?? null;
    if (n2 && n2.nodeType === Node.TEXT_NODE) n2 = n2.parentNode;
    block = (n2 as Element | null)?.closest?.(BLOCK_SEL) as HTMLElement | null;
    if (!block || block === root || !root.contains(block)) return null;
  }
  return { root, block };
}

export function toggleTag(tag: string): HTMLElement | null {
  const hit = currentBlock();
  if (!hit) return null;
  const { root, block } = hit;
  if (block.dataset.tag === tag) {
    delete block.dataset.tag;
    delete block.dataset.checked;
  } else {
    block.dataset.tag = tag;
    if (tag === "todo") block.dataset.checked = "0";
    else delete block.dataset.checked;
  }
  return root;
}

export function insertHtml(html: string): HTMLElement | null {
  const root = restoreSelection();
  if (!root) return null;
  document.execCommand("insertHTML", false, html);
  trackSelection();
  return root;
}

export function insertText(text: string): HTMLElement | null {
  const root = restoreSelection();
  if (!root) return null;
  document.execCommand("insertText", false, text);
  trackSelection();
  return root;
}

export function tableHtml(rows: number, cols: number): string {
  const head = `<tr>${"<th><br></th>".repeat(cols)}</tr>`;
  const row = `<tr>${"<td><br></td>".repeat(cols)}</tr>`;
  return `<table><tbody>${head}${row.repeat(Math.max(0, rows - 1))}</tbody></table><div><br></div>`;
}

export function currentCell(): { root: HTMLElement; cell: HTMLTableCellElement } | null {
  const r = getSavedRange();
  if (!r) return null;
  const root = textRootOf(r.startContainer);
  if (!root) return null;
  let node: Node | null = r.startContainer;
  if (node.nodeType === Node.TEXT_NODE) node = node.parentNode;
  const cell = (node as Element | null)?.closest?.("td,th") as HTMLTableCellElement | null;
  if (!cell || !root.contains(cell)) return null;
  return { root, cell };
}

export type TableOp =
  | "row-above"
  | "row-below"
  | "col-left"
  | "col-right"
  | "del-row"
  | "del-col"
  | "del-table"
  | "toggle-header";

export function tableOp(op: TableOp): HTMLElement | null {
  const hit = currentCell();
  if (!hit) return null;
  const { root, cell } = hit;
  const row = cell.parentElement as HTMLTableRowElement;
  const table = cell.closest("table") as HTMLTableElement;
  const col = cell.cellIndex;
  const rows = Array.from(table.rows);
  const blankRow = () => {
    const tr = document.createElement("tr");
    for (let i = 0; i < row.cells.length; i++) {
      const td = document.createElement("td");
      td.innerHTML = "<br>";
      tr.appendChild(td);
    }
    return tr;
  };
  switch (op) {
    case "row-above":
      row.before(blankRow());
      break;
    case "row-below":
      row.after(blankRow());
      break;
    case "col-left":
    case "col-right":
      for (const r of rows) {
        const ref = r.cells[Math.min(col, r.cells.length - 1)];
        const c = document.createElement(r.cells[0]?.tagName === "TH" ? "th" : "td");
        c.innerHTML = "<br>";
        if (!ref) r.appendChild(c);
        else if (op === "col-left") ref.before(c);
        else ref.after(c);
      }
      break;
    case "del-row":
      if (rows.length <= 1) table.remove();
      else row.remove();
      break;
    case "del-col":
      if (row.cells.length <= 1) table.remove();
      else for (const r of rows) r.cells[col]?.remove();
      break;
    case "del-table":
      table.remove();
      break;
    case "toggle-header": {
      const first = rows[0];
      if (!first) break;
      for (const c of Array.from(first.cells)) {
        const next = document.createElement(c.tagName === "TH" ? "td" : "th");
        next.innerHTML = c.innerHTML;
        c.replaceWith(next);
      }
      break;
    }
  }
  return root;
}

/** Tab / Shift+Tab inside a table moves between cells (adds a row at the end). */
export function moveCell(cell: HTMLTableCellElement, back: boolean): boolean {
  const table = cell.closest("table");
  if (!table) return false;
  const cells = Array.from(table.querySelectorAll<HTMLTableCellElement>("td,th"));
  const i = cells.indexOf(cell);
  let target = cells[back ? i - 1 : i + 1];
  if (!target && !back) {
    const row = cell.parentElement as HTMLTableRowElement;
    const tr = document.createElement("tr");
    for (let k = 0; k < row.cells.length; k++) {
      const td = document.createElement("td");
      td.innerHTML = "<br>";
      tr.appendChild(td);
    }
    row.after(tr);
    target = tr.cells[0];
  }
  if (!target) return false;
  const range = document.createRange();
  range.selectNodeContents(target);
  range.collapse(false);
  const sel = window.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(range);
  trackSelection();
  return true;
}

export type FormatSnapshot = {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  color: string;
  highlight: string;
  font: string;
  sizePx: number | null;
};

export function captureFormat(): FormatSnapshot | null {
  const root = restoreSelection();
  if (!root) return null;
  const r = getSavedRange();
  let el: Node | null = r?.startContainer ?? null;
  if (el && el.nodeType === Node.TEXT_NODE) el = el.parentNode;
  const cs = el instanceof Element ? getComputedStyle(el) : null;
  return {
    bold: document.queryCommandState("bold"),
    italic: document.queryCommandState("italic"),
    underline: document.queryCommandState("underline"),
    strike: document.queryCommandState("strikeThrough"),
    color: document.queryCommandValue("foreColor"),
    highlight: document.queryCommandValue("hiliteColor") || document.queryCommandValue("backColor"),
    font: document.queryCommandValue("fontName"),
    sizePx: cs ? parseFloat(cs.fontSize) : null,
  };
}

export function applyFormat(f: FormatSnapshot): HTMLElement | null {
  const root = restoreSelection();
  if (!root) return null;
  const toggle = (cmd: string, want: boolean) => {
    if (document.queryCommandState(cmd) !== want) document.execCommand(cmd, false);
  };
  document.execCommand("styleWithCSS", false, "true");
  toggle("bold", f.bold);
  toggle("italic", f.italic);
  toggle("underline", f.underline);
  toggle("strikeThrough", f.strike);
  if (f.color) document.execCommand("foreColor", false, f.color);
  if (f.highlight && f.highlight !== "rgba(0, 0, 0, 0)")
    document.execCommand("hiliteColor", false, f.highlight);
  if (f.font) document.execCommand("fontName", false, f.font);
  trackSelection();
  if (f.sizePx) applyFontSize(Math.round(f.sizePx * 0.75));
  return root;
}

export function normalizeUrl(raw: string): string | null {
  const u = raw.trim();
  if (!u) return null;
  if (/^(https?:|mailto:|tel:)/i.test(u)) return u;
  if (/^[\w.-]+\.[a-z]{2,}([/?#].*)?$/i.test(u)) return `https://${u}`;
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(u)) return `mailto:${u}`;
  return null;
}
