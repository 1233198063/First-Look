import { describe, expect, it } from "vitest";
import { discoverPages, pageKey } from "@/lib/agent/browser";
import { consistencyChecks, deltaE, parseRgb } from "@/lib/agent/checks/consistency";
import { goalKeywords } from "@/lib/agent/checks/hierarchy";
import { responsiveChecks } from "@/lib/agent/checks/responsive";
import { mergeAcrossDevices } from "@/lib/agent/checks/util";
import type { DomSnapshot, SnapshotElement } from "@/lib/agent/inpage";

let n = 0;
function el(p: Partial<SnapshotElement>): SnapshotElement {
  const i = n++;
  return {
    i, tag: "p", sel: `p:nth-of-type(${i})`, label: "p", box: { x: 0, y: 0, w: 100, h: 20 }, text: "", name: "", fs: 16, ff: "Inter, sans-serif",
    fw: 400, color: "rgb(20, 20, 20)", bg: "rgba(0, 0, 0, 0)", bgImage: false, radius: "0px", pad: "0px", mar: "0px", lh: "normal", role: "",
    interactive: false, heading: 0, img: false, inlineInText: false, parent: -1, ...p,
  };
}
function snap(p: Partial<DomSnapshot>): DomSnapshot {
  return {
    url: "https://x.dev/", title: "x", lang: "en", hasViewportMeta: true, viewport: { width: 390, height: 844 },
    scrollWidth: 390, scrollHeight: 2000, elements: [], overflow: [], ...p,
  };
}

describe("responsive checks", () => {
  it("reports root-cause overflow with the measured evidence", () => {
    const s = snap({
      scrollWidth: 426,
      overflow: [{ sel: ".grid > article.project-card", label: "article.project-card", box: { x: 16, y: 800, w: 410, h: 400 }, right: 426, css: { width: "410px" } }],
    });
    const [issue] = responsiveChecks("r", "home", "mobile", s).filter((i) => i.rule === "responsive/overflow");
    expect(issue.severity).toBe("high");
    expect(issue.evidence).toEqual(["Viewport width: 390px", "Element boundary: 426px", "Overflow: 36px"]);
    expect(issue.targets[0].boxes.mobile).toEqual({ x: 16, y: 800, w: 410, h: 400 });
  });

  it("flags small tap targets only on touch devices and skips inline text links", () => {
    const s = snap({
      elements: [
        el({ tag: "a", interactive: true, box: { x: 0, y: 0, w: 18, h: 18 } }),
        el({ tag: "a", interactive: true, inlineInText: true, box: { x: 0, y: 40, w: 30, h: 16 } }),
      ],
    });
    const mobile = responsiveChecks("r", "home", "mobile", s).find((i) => i.rule === "responsive/tap-target");
    expect(mobile?.targets).toHaveLength(1);
    expect(responsiveChecks("r", "home", "desktop", s).some((i) => i.rule === "responsive/tap-target")).toBe(false);
  });

  it("merges the same issue across devices", () => {
    const s = snap({ hasViewportMeta: false });
    const merged = mergeAcrossDevices([...responsiveChecks("r", "home", "mobile", s), ...responsiveChecks("r", "home", "tablet", s)]);
    const meta = merged.filter((i) => i.rule === "responsive/viewport-meta");
    expect(meta).toHaveLength(1);
    expect(meta[0].devices).toEqual(["mobile", "tablet"]);
  });
});

describe("consistency checks", () => {
  it("parses computed colours and finds near-duplicates", () => {
    expect(parseRgb("rgba(10, 20, 30, 0.5)")).toEqual([10, 20, 30, 0.5]);
    expect(deltaE([51, 51, 51], [52, 52, 52])).toBeLessThan(5);
    const s = snap({
      viewport: { width: 1440, height: 900 },
      elements: [el({ text: "Hello", color: "rgb(51, 51, 51)" }), el({ text: "World", color: "rgb(52, 52, 52)" }), el({ text: "Again", color: "rgb(51, 51, 51)" })],
    });
    const issue = consistencyChecks("r", "home", "desktop", s).find((i) => i.rule === "consistency/near-duplicate-colors");
    expect(issue?.evidence[0]).toContain("#333333 ≈ #343434");
  });

  it("counts primary font families", () => {
    const fams = ["Georgia", "Arial", "Verdana", "Courier New", "Trebuchet MS"];
    const s = snap({ elements: fams.map((f) => el({ text: "Text", ff: `${f}, serif` })) });
    const issue = consistencyChecks("r", "home", "desktop", s).find((i) => i.rule === "consistency/font-families");
    expect(issue?.title).toContain("5 different font families");
  });
});

describe("page discovery", () => {
  it("keys pages relative to the start URL", () => {
    expect(pageKey("https://x.dev/demo/portfolio", "https://x.dev/demo/portfolio")).toBe("home");
    expect(pageKey("https://x.dev/demo/portfolio/projects", "https://x.dev/demo/portfolio")).toBe("projects");
    expect(pageKey("https://x.dev/work.html", "https://x.dev/index.html")).toBe("work");
    expect(pageKey("https://x.dev/my-site/#/work/ai-crm", "https://x.dev/my-site/")).toBe("work/ai-crm");
    expect(pageKey("https://x.dev/my-site/#about", "https://x.dev/my-site/")).toBe("home");
  });

  it("prefers shallow same-origin pages and ignores external links and files", () => {
    const s = snap({
      url: "https://x.dev/",
      elements: [
        el({ tag: "a", href: "/github/repo-a" }),
        el({ tag: "a", href: "https://github.com/x" }),
        el({ tag: "a", href: "/projects#top" }),
        el({ tag: "a", href: "/cv.pdf" }),
      ],
    });
    expect(discoverPages(s, "https://x.dev/", 1)).toEqual(["https://x.dev/projects"]);
    const spa = snap({ url: "https://x.dev/", elements: [el({ tag: "a", href: "#about" }), el({ tag: "a", href: "#/work/ai-crm" }), el({ tag: "a", href: "#/work/ai-crm" })] });
    expect(discoverPages(spa, "https://x.dev/", 5)).toEqual(["https://x.dev/#/work/ai-crm"]);
  });

  it("expands goal keywords with synonyms", () => {
    expect(goalKeywords("Understand my background and explore my projects")).toEqual(expect.arrayContaining(["project", "work", "about", "resume"]));
  });
});
