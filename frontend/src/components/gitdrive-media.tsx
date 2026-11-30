"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";

export function PdfPreview({ src, thumbnail = false }: { src: string; thumbnail?: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [page, setPage] = useState(1);
  const [count, setCount] = useState(0);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  useEffect(() => { setPage(1); setCount(0); }, [src]);
  useEffect(() => {
    let disposed = false;
    let cleanup = () => {};
    setStatus("loading");
    void (async () => {
      try {
        const pdf = await import("pdfjs-dist");
        if (disposed) return;
        pdf.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
        const task = pdf.getDocument({ url: src });
        cleanup = () => { void task.destroy(); };
        const document = await task.promise;
        if (disposed) return;
        setCount(document.numPages);
        const sheet = await document.getPage(Math.min(page, document.numPages));
        const natural = sheet.getViewport({ scale: 1 });
        const viewport = sheet.getViewport({ scale: (thumbnail ? 480 : 1400) / natural.width });
        const element = canvas.current;
        if (disposed || !element) return;
        const context = element.getContext("2d");
        if (!context) throw new Error("Canvas unavailable");
        element.width = viewport.width;
        element.height = viewport.height;
        const render = sheet.render({ canvas: element, canvasContext: context, viewport });
        cleanup = () => { render.cancel(); void task.destroy(); };
        await render.promise;
        if (!disposed) setStatus("ready");
      } catch {
        if (!disposed) setStatus("error");
      }
    })();
    return () => { disposed = true; cleanup(); };
  }, [src, page, thumbnail]);
  return <span className={thumbnail ? "pdf-thumbnail" : "pdf-preview"}>
    {status === "loading" && <span className="pdf-status" role="status">Loading PDF</span>}
    {status === "error" && <span className="pdf-status">PDF preview unavailable</span>}
    <canvas ref={canvas} aria-label={`PDF page ${page}`} hidden={status !== "ready"} />
    {!thumbnail && count > 1 && <span className="pdf-controls">
      <Button variant="material" size="material" className="icon-btn" aria-label="Previous PDF page" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}><span className="msr" aria-hidden="true">chevron_left</span></Button>
      <span>{page} / {count}</span>
      <Button variant="material" size="material" className="icon-btn" aria-label="Next PDF page" disabled={page >= count} onClick={() => setPage((value) => value + 1)}><span className="msr" aria-hidden="true">chevron_right</span></Button>
    </span>}
  </span>;
}

const WAVE_LEN = 22.5, WAVE_AMP = 13, STROKE = 4.8, H = 24;

/** Wavy progress like Compose WavySlider: wave fills the stored share, flat track the rest, rounded ends. */
export function MaterialProgress({ value, label = "Upload progress" }: { value: number; indeterminate?: boolean; label?: string }) {
  const box = useRef<HTMLSpanElement>(null);
  const wave = useRef<SVGPathElement>(null);
  const track = useRef<SVGPathElement>(null);
  const target = useRef(0);
  const [shown, setShown] = useState(0);
  target.current = Math.min(100, Math.max(0, value));
  useEffect(() => {
    let raf = 0, current = 0, phase = 0, last = performance.now(), lastPct = -1;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const frame = (now: number) => {
      const dt = Math.min(64, now - last); last = now;
      current += (target.current - current) * Math.min(1, dt / 160);
      if (Math.abs(target.current - current) < 0.05) current = target.current;
      if (!reduce) phase = (phase + dt * 0.028) % WAVE_LEN;
      const w = box.current?.clientWidth ?? 200;
      const pad = STROKE / 2, end = pad + (w - STROKE) * current / 100, mid = H / 2;
      const amp = (WAVE_AMP / 2) * Math.max(0, Math.min(1, (100 - current) / 8));
      let d = `M${pad} ${mid}`;
      for (let x = pad; x <= end; x += 1.5) d += ` L${x.toFixed(1)} ${(mid + Math.sin(((x - phase) / WAVE_LEN) * Math.PI * 2) * amp).toFixed(2)}`;
      wave.current?.setAttribute("d", end > pad + 1 ? d : "");
      const ts = end + (current > 0 ? 10 : 0);
      track.current?.setAttribute("d", ts < w - pad ? `M${ts} ${mid} L${w - pad} ${mid}` : "");
      const pct = Math.round(current);
      if (pct !== lastPct) { lastPct = pct; setShown(pct); }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);
  return (
    <span className="upload-progress-row">
      <span ref={box} className="material-progress upload-progress" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={shown}>
        <svg height={H} width="100%" aria-hidden="true"><path ref={track} className="upload-track" /><path ref={wave} className="upload-wave" /></svg>
      </span>
      <span className="upload-pct">{shown}%</span>
    </span>
  );
}
