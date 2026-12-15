"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { Loader2, Minus, Plus, RotateCcw } from "lucide-react";
import type { PDFDocumentProxy, PDFDocumentLoadingTask, RenderTask, TextLayer } from "pdfjs-dist";
import type { EventMedia } from "@/lib/event-setup";
import styles from "./InvitationPdf.module.css";

type PdfLibrary = typeof import("pdfjs-dist/legacy/build/pdf.mjs");
let library: Promise<PdfLibrary> | undefined;
function loadPdfLibrary() {
  if (!library) library = import("pdfjs-dist/legacy/build/pdf.mjs").catch(error => { library = undefined; throw error; });
  return library;
}

function PdfPage({ document, number, width, zoom, initialRatio }: {
  document: PDFDocumentProxy; number: number; width: number; zoom: number; initialRatio: number;
}) {
  const container = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const text = useRef<HTMLDivElement>(null);
  const pending = useRef<RenderTask | null>(null);
  const [nearby, setNearby] = useState(number === 1);
  const [ratio, setRatio] = useState(initialRatio);
  const [painted, setPainted] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!container.current || !window.IntersectionObserver) { setNearby(true); return; }
    const observer = new IntersectionObserver(entries => setNearby(entries[0].isIntersecting || number === 1), { rootMargin: "1000px 0px" });
    observer.observe(container.current);
    return () => observer.disconnect();
  }, [number]);

  useEffect(() => {
    const target = canvas.current, layer = text.current;
    if (!target || !layer || !width) return;
    let active = true;
    let task: RenderTask | undefined, textLayer: TextLayer | undefined;
    setPainted(false);
    setError(false);
    const previous = pending.current;
    previous?.cancel();
    if (!nearby) {
      target.width = target.height = 0;
      layer.replaceChildren();
      return;
    }
    void (async () => {
      await previous?.promise.catch(() => undefined);
      if (!active) return;
      const page = await document.getPage(number);
      const natural = page.getViewport({ scale: 1 });
      const scale = width * zoom / natural.width;
      const viewport = page.getViewport({ scale });
      if (!active) return;
      setRatio(natural.width / natural.height);
      // Bound canvas memory on mobile, even for high-DPI displays and zoom.
      const pixelRatio = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(6_000_000 / (viewport.width * viewport.height)));
      target.width = Math.max(1, Math.floor(viewport.width * pixelRatio));
      target.height = Math.max(1, Math.floor(viewport.height * pixelRatio));
      task = page.render({ canvas: target, viewport, transform: pixelRatio === 1 ? undefined : [pixelRatio, 0, 0, pixelRatio, 0, 0] });
      pending.current = task;
      await task.promise;
      if (!active) return;
      setPainted(true);
      // Selectable text also gives screen readers the PDF's own text content.
      const content = await page.getTextContent();
      if (!active) return;
      layer.replaceChildren();
      layer.style.setProperty("--total-scale-factor", String(scale));
      textLayer = new (await loadPdfLibrary()).TextLayer({ textContentSource: content, container: layer, viewport });
      await textLayer.render();
    })().catch(() => { if (active) setError(true); });
    return () => { active = false; task?.cancel(); textLayer?.cancel(); };
  }, [document, number, width, zoom, nearby]);

  return <div ref={container} className={styles.page} role="group" aria-label={`Invitation page ${number}`} style={{ width: `${zoom * 100}%`, aspectRatio: String(ratio) } as CSSProperties}>
    <canvas ref={canvas} aria-hidden="true"/>
    <div ref={text} className={styles.textLayer}/>
    {!painted && <div className={styles.loading}>{error ? "This page could not be displayed. Retry the PDF or open the original below." : `Loading page ${number}…`}</div>}
  </div>;
}

export default function InvitationPdf({ asset }: { asset: EventMedia }) {
  const [document, setDocument] = useState<PDFDocumentProxy | null>(null);
  const [ratio, setRatio] = useState(1 / Math.SQRT2);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [width, setWidth] = useState(0);
  const container = useRef<HTMLDivElement>(null);
  const url = `/api/media/${asset.id}`;
  const retry = useCallback(() => setAttempt(value => value + 1), []);

  useEffect(() => {
    const target = container.current;
    if (!target) return;
    const measure = () => setWidth(Math.max(1, target.clientWidth));
    measure();
    if (!window.ResizeObserver) {
      window.addEventListener("resize", measure);
      return () => window.removeEventListener("resize", measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(target);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    let active = true;
    let task: PDFDocumentLoadingTask | undefined;
    setDocument(null);
    setError("");
    setZoom(1);
    void (async () => {
      const pdf = await loadPdfLibrary();
      if (!active) return;
      const base = `/pdfjs/${pdf.version}/`;
      pdf.GlobalWorkerOptions.workerSrc = `${base}pdf.worker.min.mjs`;
      task = pdf.getDocument({ url, cMapUrl: `${base}cmaps/`, cMapPacked: true,
        standardFontDataUrl: `${base}standard_fonts/`, wasmUrl: `${base}wasm/`,
        enableXfa: false, rangeChunkSize: 1024 * 1024 });
      const loaded = await task.promise;
      if (!active) return;
      if (!loaded.numPages || loaded.numPages > 100) throw Error("page_limit");
      const first = await loaded.getPage(1);
      if (!active) return;
      const viewport = first.getViewport({ scale: 1 });
      setRatio(viewport.width / viewport.height);
      setDocument(loaded);
    })().catch(cause => {
      if (!active) return;
      const name = cause instanceof Error ? cause.name : "";
      setError(name === "PasswordException" ? "This PDF needs a password. Please ask the host for a PDF without a password."
        : cause instanceof Error && cause.message === "page_limit" ? "This PDF is too long for the inline preview. Open the original below."
        : "We couldn’t display this invitation PDF. Please retry or open the original below.");
    });
    return () => { active = false; void task?.destroy().catch(() => undefined); };
  }, [url, attempt]);

  return <section aria-label="PDF invitation" className="min-w-0 space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-emerald-950">
      <p role="status">{document ? `Invitation · ${document.numPages} ${document.numPages === 1 ? "page" : "pages"}` : "Invitation PDF"}</p>
      {document && <div role="group" aria-label="PDF zoom" className="flex items-center gap-1">
        <button type="button" aria-label="Zoom out PDF" disabled={zoom <= 1} onClick={() => setZoom(value => Math.max(1, value - .25))} className="grid min-h-11 min-w-11 place-items-center rounded-lg border disabled:opacity-30"><Minus size={17}/></button>
        <button type="button" aria-label="Fit PDF to width" onClick={() => setZoom(1)} className="min-h-11 rounded-lg px-2 text-xs">{zoom === 1 ? "Fit width" : `${Math.round(zoom * 100)}% · Fit`}</button>
        <button type="button" aria-label="Zoom in PDF" disabled={zoom >= 2} onClick={() => setZoom(value => Math.min(2, value + .25))} className="grid min-h-11 min-w-11 place-items-center rounded-lg border disabled:opacity-30"><Plus size={17}/></button>
      </div>}
    </div>
    <div ref={container} className={styles.pages}>
      {document ? Array.from({ length: document.numPages }, (_, index) => <PdfPage key={`${asset.id}:${attempt}:${index}`} document={document} number={index + 1} width={width} zoom={zoom} initialRatio={ratio}/>)
        : <div role="status" className="grid min-h-60 place-content-center gap-3 rounded-xl bg-stone-50 p-5 text-center text-sm text-stone-600">
          {error ? <p>{error}</p> : <><Loader2 className="mx-auto animate-spin" size={22}/><p>Preparing your invitation…</p></>}
        </div>}
    </div>
    <div className="flex flex-wrap items-center gap-4 text-xs text-stone-500">
      <button type="button" onClick={retry} className="inline-flex min-h-11 items-center gap-1 font-semibold text-emerald-800 underline"><RotateCcw size={13}/>Retry PDF</button>
      <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center underline">Open original PDF</a>
    </div>
  </section>;
}
