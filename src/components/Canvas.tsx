"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { BBox, Capture, Device, Issue } from "@/lib/types";
import { fileUrl, SEVERITY_COLOR } from "./ui";

export type Zoom = "fit" | number;

export interface CanvasProps {
  capture?: Capture;
  device: Device;
  issues: Issue[];
  numbering: Map<string, number>;
  selectedId: string | null;
  onSelect: (id: string) => void;
  showIssues: boolean;
  showAttention: boolean;
  showRegions: boolean;
  zoom: Zoom;
  /** Incremented to re-scroll to the selected issue */
  locateTick?: number;
}

const boxesFor = (issue: Issue, device: Device): BBox[] =>
  issue.targets.map((t) => t.boxes[device]).filter((b): b is BBox => !!b && b.w > 0 && b.h > 0);

export function Canvas({ capture, device, issues, numbering, selectedId, onSelect, showIssues, showAttention, showRegions, zoom, locateTick }: CanvasProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [containerW, setContainerW] = useState(0);

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setContainerW(entry.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const W = capture?.width ?? 1;
  const H = capture?.height ?? 1;
  const pad = 32;
  const scale = zoom === "fit" ? Math.min(1, Math.max(0.1, (containerW - pad * 2) / W)) : zoom;

  // Scroll the selected issue's first box into view (keyed on the box, so polling doesn't re-scroll).
  const selIssue = selectedId ? issues.find((i) => i.id === selectedId) : undefined;
  const selBox = selIssue ? boxesFor(selIssue, device)[0] : undefined;
  const selKey = selBox ? `${selBox.x},${selBox.y},${selBox.w}` : "";
  useEffect(() => {
    const el = scrollRef.current;
    if (!selKey || !el) return;
    const [x, y, w] = selKey.split(",").map(Number);
    el.scrollTo({
      top: Math.max(0, y * scale + pad - el.clientHeight / 3),
      left: Math.max(0, x * scale + pad - el.clientWidth / 2 + (w * scale) / 2),
      behavior: "smooth",
    });
  }, [selKey, scale, locateTick]);

  if (!capture) {
    return (
      <div ref={scrollRef} className="flex h-full items-center justify-center text-sm text-muted">
        No capture for this page on {device} yet.
      </div>
    );
  }

  const selected = issues.find((i) => i.id === selectedId);
  const stroke = Math.max(1.5, 2 / scale);
  const visible = showIssues ? issues : selected ? [selected] : [];

  return (
    <div ref={scrollRef} className="scrollbar-thin relative h-full overflow-auto bg-canvas">
      <div style={{ padding: pad, width: W * scale + pad * 2 }}>
        <div className="relative shadow-[0_8px_40px_rgba(0,0,0,0.18)]" style={{ width: W * scale, height: H * scale }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={fileUrl(capture.screenshot)} alt={`Screenshot of ${capture.pageKey} on ${device}`} width={W * scale} height={H * scale} className="block select-none" draggable={false} />
          {showAttention && capture.attentionMap && (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={fileUrl(capture.attentionMap)} alt="" aria-hidden className="pointer-events-none absolute inset-0 h-full w-full opacity-80 mix-blend-multiply" />
            </>
          )}
          <svg className="absolute inset-0 h-full w-full" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
            {showRegions &&
              capture.attention?.regions.map((r) => (
                <g key={`r${r.rank}`} className="pointer-events-none">
                  <rect x={r.box.x} y={r.box.y} width={r.box.w} height={r.box.h} fill="none" stroke="var(--accent)" strokeWidth={stroke} strokeDasharray={`${6 / scale} ${4 / scale}`} />
                  <circle cx={r.box.x} cy={r.box.y} r={11 / scale} fill="var(--accent)" />
                  <text x={r.box.x} y={r.box.y} fill="white" fontSize={12 / scale} fontWeight={700} textAnchor="middle" dominantBaseline="central">
                    {r.rank}
                  </text>
                </g>
              ))}
            {visible.map((issue) => {
              const boxes = boxesFor(issue, device);
              const isSel = issue.id === selectedId;
              const dim = !!selectedId && !isSel;
              const color = SEVERITY_COLOR[issue.severity];
              return boxes.map((b, k) => (
                <g key={`${issue.id}-${k}`} onClick={() => onSelect(issue.id)} className="cursor-pointer" opacity={dim ? 0.3 : 1}>
                  <rect
                    x={b.x}
                    y={b.y}
                    width={b.w}
                    height={b.h}
                    fill={isSel ? `color-mix(in srgb, ${color} 14%, transparent)` : "transparent"}
                    stroke={color}
                    strokeWidth={isSel ? stroke * 1.8 : stroke}
                    className={isSel ? "fl-pulse" : undefined}
                  />
                  {k === 0 && (
                    <g>
                      <rect x={b.x} y={b.y - 20 / scale} width={26 / scale} height={18 / scale} rx={4 / scale} fill={color} />
                      <text x={b.x + 13 / scale} y={b.y - 11 / scale} fill="white" fontSize={11 / scale} fontWeight={700} textAnchor="middle" dominantBaseline="central">
                        {String(numbering.get(issue.id) ?? "").padStart(2, "0")}
                      </text>
                    </g>
                  )}
                </g>
              ));
            })}
            {/* Viewport line: what the first screen shows */}
            <line x1={0} x2={W} y1={capture.viewport.height} y2={capture.viewport.height} stroke="var(--accent)" strokeWidth={stroke * 0.8} strokeDasharray={`${10 / scale} ${6 / scale}`} opacity={0.7} />
            <text x={8 / scale} y={capture.viewport.height - 6 / scale} fill="var(--accent)" fontSize={11 / scale} fontWeight={600}>
              fold · {capture.viewport.width}×{capture.viewport.height}
            </text>
            {capture.width > capture.viewport.width && (
              <rect x={capture.viewport.width} y={0} width={capture.width - capture.viewport.width} height={H} fill="color-mix(in srgb, var(--high) 12%, transparent)" className="pointer-events-none" />
            )}
          </svg>
        </div>
      </div>
    </div>
  );
}
