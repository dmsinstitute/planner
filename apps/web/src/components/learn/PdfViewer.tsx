/**
 * Lightweight PDF.js viewer for Learn: lazy page rendering (big textbooks),
 * selectable text, zoom / fit width, page jump, and Clip — drag a box over a
 * page to drop that region onto the canvas as an image.
 */
import { type PointerEvent as RPointerEvent, useEffect, useMemo, useRef, useState } from "react";
import * as pdfjs from "pdfjs-dist";
import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import "pdfjs-dist/web/pdf_viewer.css";

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

type Props = {
  blob: Blob;
  name?: string;
  initialPage?: number;
  /** Change `nonce` to force a jump even to the same page. */
  jump?: { page: number; nonce: number } | null;
  onPageChange?: (page: number) => void;
  onClip?: (clip: { src: string; width: number; height: number; page: number }) => void;
};

type PageSize = { w: number; h: number };

const KEEP_RADIUS = 6; // pages kept rendered around the viewport

export default function PdfViewer({ blob, name, initialPage = 1, jump, onPageChange, onClip }: Props) {
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sizes, setSizes] = useState<PageSize[]>([]);
  const [scale, setScale] = useState<number | "fit">("fit");
  const [page, setPage] = useState(initialPage);
  const [pageInput, setPageInput] = useState(String(initialPage));
  const [clipMode, setClipMode] = useState(false);
  const [width, setWidth] = useState(600);
  const scrollRef = useRef<HTMLDivElement>(null);
  const pageEls = useRef<(HTMLDivElement | null)[]>([]);
  const rendered = useRef(new Map<number, { scale: number; task?: { cancel: () => void } }>());
  const onPageChangeRef = useRef(onPageChange);
  onPageChangeRef.current = onPageChange;
  const initialJumpDone = useRef(false);
  /** True once the initial jump has actually scrolled; zoom anchoring waits for it. */
  const initialJumpApplied = useRef(false);

  // Load document
  useEffect(() => {
    let cancelled = false;
    let loaded: PDFDocumentProxy | null = null;
    setDoc(null);
    setError(null);
    setSizes([]);
    rendered.current.clear();
    initialJumpDone.current = false;
    initialJumpApplied.current = false;
    void (async () => {
      try {
        const data = new Uint8Array(await blob.arrayBuffer());
        const d = await pdfjs.getDocument({ data, isEvalSupported: false }).promise;
        if (cancelled) {
          void d.destroy();
          return;
        }
        loaded = d;
        // Sizes: measure page 1 for everything, then refine in the background.
        const p1 = await d.getPage(1);
        const v = p1.getViewport({ scale: 1 });
        const all = Array.from({ length: d.numPages }, () => ({ w: v.width, h: v.height }));
        setSizes(all);
        setDoc(d);
        void (async () => {
          const next = [...all];
          let changed = false;
          for (let i = 2; i <= d.numPages && !cancelled; i++) {
            const pv = (await d.getPage(i)).getViewport({ scale: 1 });
            if (Math.abs(pv.width - v.width) > 1 || Math.abs(pv.height - v.height) > 1) {
              next[i - 1] = { w: pv.width, h: pv.height };
              changed = true;
            }
            if (i % 50 === 0 && changed && !cancelled) setSizes([...next]);
          }
          if (changed && !cancelled) setSizes(next);
        })();
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "Could not open PDF");
      }
    })();
    return () => {
      cancelled = true;
      void loaded?.destroy();
    };
  }, [blob]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const baseW = sizes[0]?.w ?? 612;
  const effScale = scale === "fit" ? Math.max(0.3, (width - 28) / baseW) : scale;

  const offsets = useMemo(() => {
    const out: number[] = [];
    let y = 8;
    for (const s of sizes) {
      out.push(y);
      y += s.h * effScale + 12;
    }
    return { tops: out, total: y };
  }, [sizes, effScale]);

  // Read layout through a ref so queued rAF jumps use the latest offsets.
  const offsetsRef = useRef(offsets);
  offsetsRef.current = offsets;

  function scrollToPage(n: number, smooth = false) {
    const el = scrollRef.current;
    const top = offsetsRef.current.tops[n - 1];
    if (!el || top === undefined) return;
    el.scrollTo({ top: top - 4, behavior: smooth ? "smooth" : "auto" });
  }

  // First jump once laid out
  useEffect(() => {
    if (!doc || initialJumpDone.current || !offsets.tops.length) return;
    initialJumpDone.current = true;
    const target = Math.min(Math.max(1, initialPage), doc.numPages);
    requestAnimationFrame(() => {
      scrollToPage(target);
      initialJumpApplied.current = true;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, offsets]);

  useEffect(() => {
    if (!jump || !doc) return;
    scrollToPage(Math.min(Math.max(1, jump.page), doc.numPages), true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jump?.nonce]);

  // Keep the same spot in view when zoom changes: anchor on the real scroll
  // position (page + fraction), not on page state that may lag a scroll.
  const lastPageRef = useRef(page);
  lastPageRef.current = page;
  const prevLayout = useRef<{ tops: number[]; scale: number } | null>(null);
  useEffect(() => {
    const el = scrollRef.current;
    const prev = prevLayout.current;
    prevLayout.current = { tops: offsets.tops, scale: effScale };
    if (!doc || !el || !prev || prev.scale === effScale || !prev.tops.length) return;
    if (!initialJumpApplied.current) {
      // Layout settled before the first jump ran: just re-render; the jump uses the new offsets.
      for (const [, r] of rendered.current) r.task?.cancel();
      rendered.current.clear();
      return;
    }
    let idx = 0;
    while (idx + 1 < prev.tops.length && prev.tops[idx + 1]! <= el.scrollTop) idx++;
    const h = (sizes[idx]?.h ?? 0) * prev.scale || 1;
    const frac = (el.scrollTop - prev.tops[idx]!) / h;
    for (const [, r] of rendered.current) r.task?.cancel();
    rendered.current.clear();
    const nextTop = (offsets.tops[idx] ?? 0) + frac * (sizes[idx]?.h ?? 0) * effScale;
    requestAnimationFrame(() => {
      el.scrollTop = nextTop;
      renderVisible();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effScale, offsets]);

  async function renderPage(n: number) {
    if (!doc) return;
    const host = pageEls.current[n - 1];
    if (!host) return;
    const existing = rendered.current.get(n);
    if (existing && existing.scale === effScale) return;
    existing?.task?.cancel();
    const entry: { scale: number; task?: { cancel: () => void } } = { scale: effScale };
    rendered.current.set(n, entry);
    let pg: PDFPageProxy;
    try {
      pg = await doc.getPage(n);
    } catch {
      return;
    }
    if (rendered.current.get(n) !== entry) return;
    const viewport = pg.getViewport({ scale: effScale });
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const canvas = document.createElement("canvas");
    canvas.width = Math.floor(viewport.width * dpr);
    canvas.height = Math.floor(viewport.height * dpr);
    canvas.style.width = `${viewport.width}px`;
    canvas.style.height = `${viewport.height}px`;
    canvas.className = "pdf-canvas";
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const task = pg.render({
      canvasContext: ctx,
      viewport,
      transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined,
    });
    entry.task = task;
    try {
      await task.promise;
    } catch {
      return; // cancelled
    }
    if (rendered.current.get(n) !== entry) return;
    host.querySelector(".pdf-canvas")?.remove();
    host.querySelector(".textLayer")?.remove();
    host.prepend(canvas);
    const textDiv = document.createElement("div");
    textDiv.className = "textLayer";
    host.appendChild(textDiv);
    host.style.setProperty("--scale-factor", String(effScale));
    try {
      const tl = new pdfjs.TextLayer({
        textContentSource: pg.streamTextContent(),
        container: textDiv,
        viewport,
      });
      await tl.render();
    } catch {
      /* text layer is best effort */
    }
  }

  function unrender(n: number) {
    const r = rendered.current.get(n);
    r?.task?.cancel();
    rendered.current.delete(n);
    const host = pageEls.current[n - 1];
    host?.querySelector(".pdf-canvas")?.remove();
    host?.querySelector(".textLayer")?.remove();
  }

  function visibleRange(): [number, number, number] {
    const el = scrollRef.current;
    if (!el || !offsets.tops.length) return [1, 1, 1];
    const top = el.scrollTop;
    const bottom = top + el.clientHeight;
    let first = 1;
    let last = 1;
    let current = 1;
    const mid = top + el.clientHeight * 0.35;
    for (let i = 0; i < offsets.tops.length; i++) {
      const t = offsets.tops[i]!;
      const b = t + (sizes[i]?.h ?? 0) * effScale;
      if (b >= top && first === 1 && t <= bottom) first = i + 1;
      if (t <= bottom) last = i + 1;
      if (t <= mid) current = i + 1;
    }
    return [first, last, current];
  }

  function renderVisible() {
    if (!doc) return;
    const [first, last, current] = visibleRange();
    for (let n = Math.max(1, first - 1); n <= Math.min(doc.numPages, last + 1); n++) void renderPage(n);
    for (const n of [...rendered.current.keys()]) {
      if (n < first - KEEP_RADIUS || n > last + KEEP_RADIUS) unrender(n);
    }
    if (current !== lastPageRef.current) {
      setPage(current);
      setPageInput(String(current));
      onPageChangeRef.current?.(current);
    }
  }

  useEffect(() => {
    renderVisible();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, offsets]);

  // ---- clip ----
  const [drag, setDrag] = useState<{ page: number; x0: number; y0: number; x1: number; y1: number } | null>(null);

  function finishClip() {
    const d = drag;
    setDrag(null);
    if (!d || !onClip) return;
    const host = pageEls.current[d.page - 1];
    const canvas = host?.querySelector<HTMLCanvasElement>(".pdf-canvas");
    if (!canvas) return;
    const x = Math.min(d.x0, d.x1);
    const y = Math.min(d.y0, d.y1);
    const w = Math.abs(d.x1 - d.x0);
    const h = Math.abs(d.y1 - d.y0);
    if (w < 8 || h < 8) return;
    const ratio = canvas.width / canvas.clientWidth;
    const out = document.createElement("canvas");
    out.width = Math.round(w * ratio);
    out.height = Math.round(h * ratio);
    out.getContext("2d")?.drawImage(canvas, x * ratio, y * ratio, w * ratio, h * ratio, 0, 0, out.width, out.height);
    // Store at screen size relative to 100% zoom so clips look the same size as the page.
    const cssW = Math.round(w / effScale * 1.25);
    const cssH = Math.round(h / effScale * 1.25);
    onClip({ src: out.toDataURL("image/png"), width: cssW, height: cssH, page: d.page });
    setClipMode(false);
  }

  function relPos(e: RPointerEvent, n: number) {
    const r = pageEls.current[n - 1]!.getBoundingClientRect();
    return { x: Math.max(0, Math.min(r.width, e.clientX - r.left)), y: Math.max(0, Math.min(r.height, e.clientY - r.top)) };
  }

  const numPages = doc?.numPages ?? 0;

  return (
    <div className="pdfv">
      <div className="pdfv-bar">
        <span className="pdfv-name" title={name}>{name ?? "PDF"}</span>
        <button type="button" className="btn ghost" title="Previous page" disabled={page <= 1} onClick={() => scrollToPage(page - 1, true)}>‹</button>
        <form
          className="pdfv-page"
          onSubmit={(e) => {
            e.preventDefault();
            const field = e.currentTarget.querySelector("input");
            const n = Math.round(Number(field?.value ?? pageInput));
            if (n >= 1 && n <= numPages) scrollToPage(n, true);
            else setPageInput(String(page));
          }}
        >
          <input className="input" value={pageInput} onChange={(e) => setPageInput(e.target.value)} aria-label="Page number" inputMode="numeric" />
          <span>/ {numPages || "…"}</span>
        </form>
        <button type="button" className="btn ghost" title="Next page" disabled={page >= numPages} onClick={() => scrollToPage(page + 1, true)}>›</button>
        <span className="pdfv-sep" />
        <button type="button" className="btn ghost" title="Zoom out" onClick={() => setScale(Math.max(0.3, +(effScale - 0.15).toFixed(2)))}>−</button>
        <button type="button" className={`btn ghost${scale === "fit" ? " active" : ""}`} title="Fit width" onClick={() => setScale("fit")}>
          {scale === "fit" ? "Fit" : `${Math.round(effScale * 100)}%`}
        </button>
        <button type="button" className="btn ghost" title="Zoom in" onClick={() => setScale(Math.min(4, +(effScale + 0.15).toFixed(2)))}>+</button>
        {onClip && (
          <button
            type="button"
            className={`btn ${clipMode ? "" : "secondary"}`}
            title="Drag a box over the page to copy it onto the canvas"
            onClick={() => setClipMode((v) => !v)}
          >
            ✂ Clip
          </button>
        )}
      </div>
      <div ref={scrollRef} className={`pdfv-scroll${clipMode ? " clipping" : ""}`} onScroll={renderVisible}>
        {error ? (
          <div className="empty">{error}</div>
        ) : !doc ? (
          <div className="empty">Opening PDF…</div>
        ) : (
          <div className="pdfv-pages" style={{ height: offsets.total }}>
            {sizes.map((s, i) => (
              <div
                key={i}
                ref={(el) => {
                  pageEls.current[i] = el;
                }}
                className="pdfv-pagebox"
                data-page={i + 1}
                style={{ top: offsets.tops[i], width: s.w * effScale, height: s.h * effScale }}
                onPointerDown={(e) => {
                  if (!clipMode) return;
                  e.preventDefault();
                  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                  const p = relPos(e, i + 1);
                  setDrag({ page: i + 1, x0: p.x, y0: p.y, x1: p.x, y1: p.y });
                }}
                onPointerMove={(e) => {
                  if (!drag || drag.page !== i + 1) return;
                  const p = relPos(e, i + 1);
                  setDrag({ ...drag, x1: p.x, y1: p.y });
                }}
                onPointerUp={finishClip}
              >
                <span className="pdfv-pagenum">{i + 1}</span>
                {drag && drag.page === i + 1 && (
                  <div
                    className="pdfv-clipbox"
                    style={{
                      left: Math.min(drag.x0, drag.x1),
                      top: Math.min(drag.y0, drag.y1),
                      width: Math.abs(drag.x1 - drag.x0),
                      height: Math.abs(drag.y1 - drag.y0),
                    }}
                  />
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
