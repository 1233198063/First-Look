import type { Device, Issue } from "../../types";
import type { DomSnapshot } from "../inpage";
import { makeIssue, px, target } from "./util";

export function responsiveChecks(runId: string, pageKey: string, device: Device, snap: DomSnapshot): Issue[] {
  const out: Issue[] = [];
  const vw = snap.viewport.width;
  const touch = device !== "desktop";

  if (touch && !snap.hasViewportMeta) {
    out.push(
      makeIssue(runId, {
        pageKey, category: "responsive", rule: "responsive/viewport-meta", severity: "high", confidence: "verified",
        title: "The page has no responsive viewport meta tag.",
        description: "Without <meta name=\"viewport\"> mobile browsers render the page at ~980px and shrink it, so text and buttons become tiny.",
        suggestion: 'Add <meta name="viewport" content="width=device-width, initial-scale=1"> to the <head>.',
        evidence: ["meta[name=viewport]: missing"], devices: [device], targets: [],
      }),
    );
  }

  // Horizontal overflow — one issue per root-cause element.
  const pageOverflow = snap.scrollWidth - vw;
  const roots = snap.overflow.slice(0, 5);
  for (const el of roots) {
    const overflow = el.right - vw;
    if (overflow < 2) continue;
    out.push(
      makeIssue(runId, {
        pageKey, category: "responsive", rule: "responsive/overflow", severity: overflow > 8 ? "high" : "medium", confidence: "verified",
        title: `${el.label} extends beyond the viewport at ${vw}px.`,
        description: `The element's right edge sits ${px(overflow)} past the viewport, ${pageOverflow > 1 ? "which creates horizontal scrolling for the whole page" : "so part of it is cut off"}.`,
        suggestion: "Constrain the element with max-width: 100% (and box-sizing: border-box), let flex children shrink (min-width: 0), or switch fixed widths to fluid units at this breakpoint.",
        evidence: [`Viewport width: ${px(vw)}`, `Element boundary: ${px(el.right)}`, `Overflow: ${px(overflow)}`],
        devices: [device],
        targets: [target(el.sel, el.label, device, el.box, el.css)],
      }),
    );
  }
  if (pageOverflow > 1 && roots.length === 0) {
    out.push(
      makeIssue(runId, {
        pageKey, category: "responsive", rule: "responsive/page-scroll-x", severity: "high", confidence: "verified",
        title: `The page scrolls horizontally at ${vw}px.`,
        description: "The document is wider than the viewport, so users can accidentally pan sideways.",
        suggestion: "Find the widest element with DevTools (outline: 1px solid red on *) and constrain it; avoid 100vw widths inside padded containers.",
        evidence: [`Viewport width: ${px(vw)}`, `Document width: ${px(snap.scrollWidth)}`, `Overflow: ${px(pageOverflow)}`],
        devices: [device], targets: [],
      }),
    );
  }

  if (touch) {
    const small = snap.elements.filter(
      (e) => e.interactive && !e.inlineInText && (e.box.w < 24 || e.box.h < 24) && e.box.w > 0 && e.box.y < snap.scrollHeight,
    );
    if (small.length) {
      out.push(
        makeIssue(runId, {
          pageKey, category: "responsive", rule: "responsive/tap-target", severity: small.length > 3 ? "medium" : "low", confidence: "verified",
          title: `${small.length} tap target${small.length > 1 ? "s are" : " is"} smaller than 24×24px on touch screens.`,
          description: "WCAG 2.2 (2.5.8 Target Size) asks for at least 24×24 CSS px; 44×44 is the comfortable touch size on phones.",
          suggestion: "Increase padding or set min-width/min-height: 44px on icon links and buttons; keep at least 8px between adjacent targets.",
          evidence: small.slice(0, 6).map((e) => `${e.label}${e.name ? ` “${e.name.slice(0, 30)}”` : ""}: ${e.box.w}×${e.box.h}px`),
          devices: [device],
          targets: small.slice(0, 12).map((e) => target(e.sel, e.label, device, e.box, { width: px(e.box.w), height: px(e.box.h), padding: e.pad })),
        }),
      );
    }

    const tiny = snap.elements.filter((e) => e.text.length >= 4 && e.fs > 0 && e.fs < 12);
    if (tiny.length) {
      out.push(
        makeIssue(runId, {
          pageKey, category: "responsive", rule: "responsive/small-text", severity: "low", confidence: "verified",
          title: `${tiny.length} text element${tiny.length > 1 ? "s use" : " uses"} a font size below 12px on small screens.`,
          description: "Text under 12px is hard to read on phones and forces pinch-zoom.",
          suggestion: "Use at least 14px for secondary text and 16px for body copy on small screens.",
          evidence: tiny.slice(0, 5).map((e) => `${e.label} “${e.text.slice(0, 30)}”: ${e.fs}px`),
          devices: [device],
          targets: tiny.slice(0, 10).map((e) => target(e.sel, e.label, device, e.box, { "font-size": `${e.fs}px` })),
        }),
      );
    }
  }
  return out;
}
