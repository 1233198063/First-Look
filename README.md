# FirstLook — AI Visual Review Agent

An AI design reviewer that **sees** your website, **interacts** with it, and helps you **improve** it.

FirstLook looks at a page like a UX designer, operates it like a QA engineer and pinpoints problems like a frontend engineer. Every finding comes with evidence, the exact element on the screenshot, and — for measured issues — a one-click re-verification against the live site.

| Dimension | Core question | How FirstLook answers it |
| --- | --- | --- |
| Visual Hierarchy | What will users notice first? | Predicted Attention Map (saliency model) + DOM ranking, Claude vision review |
| Usability | Can users complete their goal? | Goal-based task agent, link health, link-text checks |
| Responsive Design | Is the experience consistent across devices? | Root-cause overflow detection, tap targets, text size, viewport meta at 1440 / 768 / 390 |
| Accessibility | Are there accessibility barriers? | axe-core (WCAG 2.0–2.2 A/AA + best practice) on every page × device |
| Design Consistency | Are type, colour and spacing unified? | Font families, type scale, near-duplicate colours (ΔE), button variants, 4px spacing grid |

## Quick start

```bash
npm install
npx playwright install chromium
cp .env.example .env.local      # optional: add ANTHROPIC_API_KEY
npm run dev
```

Open http://localhost:3000, click **Fill the form with the demo** and **Start review**.

### Review a site on your computer

Switch the form to **Local files** and paste a folder or `.html` path (Windows: Shift + right-click → *Copy as path*; quotes and `file://` URLs are fine).

- FirstLook serves the folder on a private loopback server (`127.0.0.1`, random port, no caching), so root-relative assets like `/css/site.css`, multi-page links and link checks behave as they would in production. Edit your files and press **Re-verify** or **Re-run review** to see the change immediately.
- For a project folder it looks for built output in `dist/`, `build/`, `out/`, `_site/`, `public/` or `docs/`. Un-built Vite/React source (an `index.html` that loads `.tsx`/`.jsx`) is rejected with instructions: build it, or run its dev server and review the `http://localhost:…` URL instead.
- Single-page apps (only one HTML file) get a client-side-routing fallback to `index.html`.
- Runs of the same folder form one version history, so Before / After comparison works across edits.

Because the server can read local files, `npm run dev` / `npm start` bind to `127.0.0.1` only.

### Try the before / after flow with the demo portfolio

The app serves a deliberately flawed sample portfolio at `/demo/portfolio`.

1. Review it with the demo toggle on **v1 · before**: a decorative blob out-weighs a low-contrast headline, a project card overflows at 390px, the "Live demo" link 404s, the GitHub link only appears on hover, images lack alt text, five font families…
2. Switch the toggle to **v2 · fixed** (simulating "I fixed my portfolio") and press **Re-run review** in the workbench.
3. Open **Compare**: drag the before/after slider, and see which issues were resolved, which persist (the 11px footer) and which are new (a low-contrast "Download CV" link), plus which tasks now pass.

## Claude vs heuristic mode

With `ANTHROPIC_API_KEY` set, Claude (`claude-opus-5` by default, override with `FIRSTLOOK_MODEL`) does the judgement work:

- **Plan** — proposes audience-specific focus areas and goal-based tasks when you don't supply any.
- **Vision review** — reads the first screen plus the attention overlay and adds *AI Observations* tied to DOM elements.
- **Task agent** — each step sees a screenshot and the indexed interactive elements and chooses `click / scroll / type / back / finish`.
- **Verify & summarize** — adjusts severities, drops AI observations that duplicate measurements, and answers the five core questions.

Requests use structured outputs (Zod) with adaptive thinking, and opt into server-side refusal fallbacks (`fallbacks: "default"`); if an account doesn't have that beta, FirstLook retries once without it.

Without a key everything measured still runs, the plan and summary are built from the measurements, and tasks are driven by a deterministic keyword policy. The UI labels which mode produced each result.

## Verified vs AI Observation

- **Verified** — measured in the browser and reproducible: overflow boundaries, axe-core violations, HTTP statuses, computed styles, failed task steps. These can be re-verified from the issue panel, which re-runs only that check (or replays the task) against the live site.
- **AI Observation** — judgement: Claude's vision review and the attention-map heuristics (e.g. "the decorative visual may draw more attention than the headline").

The **Predicted Attention Map** is a bottom-up saliency prediction (multi-scale CIELab centre-surround contrast with a fold/reading-position prior). It is labelled as a prediction everywhere and is not eye-tracking data. The goal-based task results show how an automated agent navigates the site; real user experience still needs testing with people.

## Architecture

```
Next.js route ──► startRun() ──► executeRun()  (in-process job, progress persisted to SQLite)
                                   │
   1 plan ─ 2 open & discover ─ 3 capture (Playwright: full-page screenshot, DOM snapshot, axe, links)
   4 hierarchy (saliency + heuristics + Claude vision) ─ 5 responsive ─ 6 tasks (agent loop)
   7 accessibility ─ 8 consistency & links ─ 9 verify & summarize ─ 10 report
```

```
src/lib/agent/
  browser.ts        Playwright contexts per device, settle + lazy-load scroll, page discovery
  inpage.ts         In-page scripts (DOM snapshot, root-cause overflow, interactive element marking)
  saliency.ts       Attention model (pure, unit-tested) · attention.ts maps it onto DOM elements
  checks/           responsive · accessibility (axe) · consistency · hierarchy · links
  task-runner.ts    Goal-based UX testing agent (Claude or heuristic policy)
  review-llm.ts     Plan, vision review, verify & summarize
  pipeline.ts       Orchestration and progress · reverify.ts single-issue re-verification
src/lib/local-site.ts  Local folder detection + loopback static server for on-disk sites
src/lib/compare.ts  Issue fingerprint diff (resolved / persisting / new) and task diff
src/components/     Workbench, Canvas (SVG annotations), CompareSlider, panels
demo/               v1 (flawed) and v2 (fixed) demo portfolio
data/               SQLite db + screenshots (git-ignored)
```

Issues are matched across runs by a fingerprint of category, rule, page and (for element-level rules) a normalised selector, so before/after comparison works even when the DOM shifts.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the app |
| `npm test` | Vitest unit tests (saliency, checks, diffing, local sites) |
| `npm run typecheck` | Generate route types and run `tsc` |
| `npm run lint` | ESLint |
| `npm run build` | Production build |

## Limitations

- Reviews run in the Next.js server process, so this is meant to run locally (or on a long-lived Node server), not on serverless functions.
- Pages behind logins, CAPTCHAs or bot protection can't be captured.
- Full-page captures are capped at 12,000px height.
- axe-core catches a subset of WCAG issues; manual testing is still required.
