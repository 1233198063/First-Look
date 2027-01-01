"use client";

import { ChevronsLeftRight } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import type { Capture } from "@/lib/types";
import { fileUrl } from "./ui";

/** Draggable before/after image comparison. Left of the handle = before, right = after. */
export function CompareSlider({ before, after, beforeLabel = "Before", afterLabel = "After" }: { before?: Capture; after?: Capture; beforeLabel?: string; afterLabel?: string }) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [containerW, setContainerW] = useState(0);
  const [pos, setPos] = useState(0.5);
  const dragging = useRef(false);

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setContainerW(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  if (!before || !after) {
    return (
      <div ref={scrollRef} className="flex h-full items-center justify-center p-6 text-center text-sm text-muted">
        {before || after ? "This page/device was only captured in one of the two runs." : "No captures to compare."}
      </div>
    );
  }

  const W = Math.max(before.width, after.width);
  const H = Math.max(before.height, after.height);
  const pad = 32;
  const scale = Math.min(1, Math.max(0.1, (containerW - pad * 2) / W));

  const move = (clientX: number) => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return;
    setPos(Math.min(1, Math.max(0, (clientX - rect.left) / rect.width)));
  };

  return (
    <div ref={scrollRef} className="scrollbar-thin relative h-full overflow-auto bg-canvas">
      <div style={{ padding: pad }}>
        <div
          ref={stageRef}
          className="relative mx-auto touch-none select-none shadow-[0_8px_40px_rgba(0,0,0,0.18)]"
          style={{ width: W * scale, height: H * scale }}
          onPointerDown={(e) => {
            dragging.current = true;
            (e.target as Element).setPointerCapture?.(e.pointerId);
            move(e.clientX);
          }}
          onPointerMove={(e) => dragging.current && move(e.clientX)}
          onPointerUp={() => (dragging.current = false)}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={fileUrl(after.screenshot)} alt={afterLabel} draggable={false} className="absolute left-0 top-0 block" style={{ width: after.width * scale, height: after.height * scale }} />
          <div className="absolute inset-0 overflow-hidden" style={{ clipPath: `inset(0 ${(1 - pos) * 100}% 0 0)` }}>
            <div className="absolute inset-0 bg-canvas" />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={fileUrl(before.screenshot)} alt={beforeLabel} draggable={false} className="absolute left-0 top-0 block" style={{ width: before.width * scale, height: before.height * scale }} />
          </div>
          <div className="pointer-events-none absolute inset-y-0" style={{ left: `${pos * 100}%` }}>
            <div className="absolute inset-y-0 -left-px w-0.5 bg-accent" />
          </div>
          <div
            role="slider"
            tabIndex={0}
            aria-label="Before / after position"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(pos * 100)}
            onKeyDown={(e) => {
              if (e.key === "ArrowLeft") setPos((p) => Math.max(0, p - 0.05));
              if (e.key === "ArrowRight") setPos((p) => Math.min(1, p + 0.05));
            }}
            className="z-10 -ml-5 flex h-10 w-10 cursor-ew-resize items-center justify-center rounded-full bg-accent text-white shadow-lg outline-none focus-visible:ring-4 focus-visible:ring-accent/40"
            style={{ position: "absolute", left: `${pos * 100}%`, top: Math.min(H * scale - 40, 240) }}
          >
            <ChevronsLeftRight size={18} />
          </div>
          <span className="pointer-events-none absolute left-3 top-3 rounded-md bg-black/70 px-2 py-1 text-xs font-semibold text-white">{beforeLabel}</span>
          <span className="pointer-events-none absolute right-3 top-3 rounded-md bg-accent px-2 py-1 text-xs font-semibold text-white">{afterLabel}</span>
        </div>
      </div>
    </div>
  );
}
