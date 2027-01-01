import type { AttentionRegion, Device, Issue } from "../../types";
import type { DomSnapshot, SnapshotElement } from "../inpage";
import { makeIssue, target } from "./util";

const STOP = new Set(["the", "and", "for", "with", "that", "this", "from", "into", "your", "their", "about", "explore", "understand", "find", "open", "most", "relevant", "developer", "developers", "user", "users"]);
const SYNONYMS: Record<string, string[]> = {
  project: ["project", "projects", "work", "portfolio", "case", "studies", "showcase"],
  background: ["about", "resume", "cv", "experience", "background", "bio"],
  contact: ["contact", "email", "hire", "talk", "connect"],
  github: ["github", "code", "repo", "repository", "source"],
  demo: ["demo", "live", "preview", "try"],
};

export function goalKeywords(goal: string): string[] {
  const words = goal.toLowerCase().match(/[a-z]{3,}/g) ?? [];
  const out = new Set<string>();
  for (const w of words) {
    if (STOP.has(w)) continue;
    const stem = w.replace(/s$/, "");
    out.add(stem);
    for (const [key, syn] of Object.entries(SYNONYMS)) if (syn.includes(w) || syn.includes(stem) || key === stem) syn.forEach((s) => out.add(s));
  }
  return [...out];
}

const pct = (n: number) => `${(n * 100).toFixed(1)}%`;

export function findHeadline(snap: DomSnapshot): SnapshotElement | undefined {
  const fold = snap.viewport.height;
  const inFold = snap.elements.filter((e) => e.box.y < fold && e.text.length >= 2);
  return inFold.find((e) => e.heading === 1) ?? [...inFold].sort((a, b) => b.fs - a.fs)[0];
}

export function hierarchyChecks(
  runId: string,
  pageKey: string,
  device: Device,
  snap: DomSnapshot,
  attention: { regions: AttentionRegion[]; clutter: number; scoreOf: (el: SnapshotElement) => number },
  goal: string,
): Issue[] {
  const out: Issue[] = [];
  const fold = snap.viewport.height;
  const bySel = new Map(snap.elements.map((e) => [e.sel, e]));
  const regions = attention.regions;
  const headline = findHeadline(snap);

  if (!headline) {
    out.push(
      makeIssue(runId, {
        pageKey, category: "visual-hierarchy", rule: "hierarchy/no-headline", severity: "medium", confidence: "ai-observation",
        title: "There is no clear headline in the first screen.",
        description: "Visitors scan the top of the page for a headline that tells them who this is and what they do.",
        suggestion: "Add a prominent h1 above the fold that states your name and role in one line.",
        evidence: [`Viewport: ${snap.viewport.width}×${fold}px`, "No h1 or large text found above the fold"],
        devices: [device], targets: [],
      }),
    );
  } else if (regions.length) {
    const headRegion = regions.find((r) => r.selector === headline.sel || (r.selector && bySel.get(r.selector)?.parent === headline.i));
    const rank = headRegion?.rank ?? -1;
    const top = regions[0];
    const topEl = top.selector ? bySel.get(top.selector) : undefined;
    if (rank === -1 || rank > 2) {
      const decorative = !!topEl && (topEl.img || topEl.bgImage) && top.selector !== headline.sel;
      const headShare = attention.scoreOf(headline);
      out.push(
        makeIssue(runId, {
          pageKey, category: "visual-hierarchy", rule: decorative ? "hierarchy/decorative-dominates" : "hierarchy/headline-not-dominant",
          severity: "medium", confidence: "ai-observation",
          title: decorative
            ? "The decorative visual may draw more attention than the primary headline."
            : "The primary headline may not be the first thing users notice.",
          description: `The predicted attention map ranks ${top.label} first, while the headline “${(headline.text || headline.name).slice(0, 60)}” ranks ${rank === -1 ? "outside the top 8" : `#${rank}`}.`,
          suggestion: decorative
            ? "Consider reducing the visual's weight (size, saturation, contrast) or increasing the headline's size and contrast."
            : "Increase the headline's size, weight or contrast, or quiet the competing element so the headline leads the eye.",
          evidence: [
            `Headline predicted attention: ${pct(headShare)} of the first screen`,
            `Top-ranked region: ${top.label} (${pct(top.share)})`,
            `Headline font size: ${headline.fs}px`,
            "Source: Predicted Attention Map (not eye-tracking data)",
          ],
          devices: [device],
          targets: [
            target(headline.sel, headline.label, device, headline.box, { "font-size": `${headline.fs}px`, "font-weight": String(headline.fw), color: headline.color }),
            ...(topEl && top.selector !== headline.sel ? [target(topEl.sel, topEl.label, device, topEl.box)] : []),
          ],
        }),
      );
    }
  }

  if (attention.clutter > 0.22) {
    out.push(
      makeIssue(runId, {
        pageKey, category: "visual-hierarchy", rule: "hierarchy/clutter", severity: "low", confidence: "ai-observation",
        title: "The first screen looks visually busy.",
        description: "A high density of edges and competing elements spreads attention thin, so nothing clearly leads.",
        suggestion: "Remove or group secondary elements in the hero and increase whitespace between blocks.",
        evidence: [`Edge density (first screen): ${pct(attention.clutter)}`, "Threshold: 22%"],
        devices: [device], targets: [],
      }),
    );
  }

  // Goal-oriented CTA visibility — a landing-page concern, so only on the start page.
  if (pageKey !== "home") return out;
  const keywords = goalKeywords(goal);
  const matches = (e: SnapshotElement) => {
    const name = `${e.name} ${e.text} ${e.href ?? ""}`.toLowerCase();
    return keywords.some((k) => name.includes(k));
  };
  const ctas = snap.elements.filter((e) => e.interactive && e.box.y < fold && e.box.y + e.box.h > 0 && matches(e));
  if (!ctas.length) {
    out.push(
      makeIssue(runId, {
        pageKey, category: "usability", rule: "hierarchy/no-goal-cta", severity: "medium", confidence: "ai-observation",
        title: "No call-to-action toward the primary goal is visible above the fold.",
        description: `Nothing in the first screen links to what the target audience came for (looked for: ${keywords.slice(0, 8).join(", ")}).`,
        suggestion: "Add a clear primary button in the hero, e.g. “View projects”, plus a secondary link such as “Résumé”.",
        evidence: [`Viewport: ${snap.viewport.width}×${fold}px`, `Interactive elements above the fold: ${snap.elements.filter((e) => e.interactive && e.box.y < fold).length}`],
        devices: [device], targets: [],
      }),
    );
  } else {
    const best = ctas
      .map((e) => ({ e, share: attention.scoreOf(e), rank: regions.find((r) => r.selector === e.sel)?.rank ?? -1 }))
      .sort((a, b) => b.share - a.share)[0];
    if (best.rank === -1 || best.rank > 5) {
      out.push(
        makeIssue(runId, {
          pageKey, category: "visual-hierarchy", rule: "hierarchy/cta-visibility", severity: "low", confidence: "ai-observation",
          title: `The main call-to-action “${(best.e.name || best.e.text || best.e.href || best.e.label).slice(0, 40)}” has low predicted visibility.`,
          description: "The link that serves the primary goal does not stand out in the predicted attention map.",
          suggestion: "Give the CTA a filled, high-contrast style and more whitespace around it.",
          evidence: [`Predicted attention share: ${pct(best.share)}`, `Rank: ${best.rank === -1 ? "outside top 8" : `#${best.rank}`}`, "Source: Predicted Attention Map"],
          devices: [device],
          targets: [target(best.e.sel, best.e.label, device, best.e.box, { color: best.e.color, "background-color": best.e.bg, "font-size": `${best.e.fs}px` })],
        }),
      );
    }
  }

  return out;
}
