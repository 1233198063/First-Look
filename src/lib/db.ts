import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import type { Capture, Issue, PageRecord, ReviewInput, Run, TaskResult } from "./types";

// Runtime data lives outside the build; excluded from Turbopack file tracing.
export const DATA_DIR = path.resolve(/*turbopackIgnore: true*/ process.env.FIRSTLOOK_DATA_DIR ?? path.join(process.cwd(), "data"));

const globalForDb = globalThis as unknown as { __firstlookDb?: Database.Database };

function open(): Database.Database {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const db = new Database(path.join(DATA_DIR, "firstlook.db"));
  db.pragma("journal_mode = WAL");
  db.exec(`
    CREATE TABLE IF NOT EXISTS runs (
      id TEXT PRIMARY KEY,
      url TEXT NOT NULL,
      created_at TEXT NOT NULL,
      data TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS runs_url ON runs(url);
    CREATE TABLE IF NOT EXISTS pages (
      run_id TEXT NOT NULL,
      key TEXT NOT NULL,
      data TEXT NOT NULL,
      PRIMARY KEY (run_id, key)
    );
    CREATE TABLE IF NOT EXISTS captures (
      run_id TEXT NOT NULL,
      page_key TEXT NOT NULL,
      device TEXT NOT NULL,
      data TEXT NOT NULL,
      PRIMARY KEY (run_id, page_key, device)
    );
    CREATE TABLE IF NOT EXISTS issues (
      id TEXT PRIMARY KEY,
      run_id TEXT NOT NULL,
      data TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS issues_run ON issues(run_id);
    CREATE TABLE IF NOT EXISTS tasks (
      id TEXT PRIMARY KEY,
      run_id TEXT NOT NULL,
      data TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS tasks_run ON tasks(run_id);
  `);
  return db;
}

function db(): Database.Database {
  globalForDb.__firstlookDb ??= open();
  return globalForDb.__firstlookDb;
}

const parse = <T>(row: { data: string } | undefined): T | undefined => (row ? (JSON.parse(row.data) as T) : undefined);
const parseAll = <T>(rows: { data: string }[]): T[] => rows.map((r) => JSON.parse(r.data) as T);

/** Groups runs of the same site into a version history: the folder for local sites, else origin + path. */
export function historyKey(input: Pick<ReviewInput, "url" | "localPath">): string {
  if (input.localPath) return `file:${process.platform === "win32" ? input.localPath.toLowerCase() : input.localPath}`;
  const u = new URL(input.url);
  return `${u.origin}${u.pathname.replace(/\/+$/, "")}`;
}

export const runs = {
  save(run: Run) {
    db()
      .prepare(
        `INSERT INTO runs (id, url, created_at, data) VALUES (?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET data = excluded.data`,
      )
      .run(run.id, historyKey(run.input), run.createdAt, JSON.stringify(run));
  },
  get(id: string): Run | undefined {
    return parse<Run>(db().prepare("SELECT data FROM runs WHERE id = ?").get(id) as { data: string } | undefined);
  },
  list(limit = 30): Run[] {
    return parseAll<Run>(db().prepare("SELECT data FROM runs ORDER BY created_at DESC LIMIT ?").all(limit) as { data: string }[]);
  },
  history(input: Pick<ReviewInput, "url" | "localPath">): Run[] {
    return parseAll<Run>(
      db().prepare("SELECT data FROM runs WHERE url = ? ORDER BY created_at DESC").all(historyKey(input)) as { data: string }[],
    );
  },
};

export const pages = {
  save(page: PageRecord) {
    db()
      .prepare(`INSERT OR REPLACE INTO pages (run_id, key, data) VALUES (?, ?, ?)`)
      .run(page.runId, page.key, JSON.stringify(page));
  },
  list(runId: string): PageRecord[] {
    return parseAll<PageRecord>(db().prepare("SELECT data FROM pages WHERE run_id = ?").all(runId) as { data: string }[]).sort(
      (a, b) => a.order - b.order,
    );
  },
};

export const captures = {
  save(c: Capture) {
    db()
      .prepare(`INSERT OR REPLACE INTO captures (run_id, page_key, device, data) VALUES (?, ?, ?, ?)`)
      .run(c.runId, c.pageKey, c.device, JSON.stringify(c));
  },
  list(runId: string): Capture[] {
    return parseAll<Capture>(db().prepare("SELECT data FROM captures WHERE run_id = ?").all(runId) as { data: string }[]);
  },
};

export const issues = {
  saveAll(list: Issue[]) {
    const stmt = db().prepare(`INSERT OR REPLACE INTO issues (id, run_id, data) VALUES (?, ?, ?)`);
    db().transaction(() => list.forEach((i) => stmt.run(i.id, i.runId, JSON.stringify(i))))();
  },
  replaceForRun(runId: string, list: Issue[]) {
    db().transaction(() => {
      db().prepare("DELETE FROM issues WHERE run_id = ?").run(runId);
      issues.saveAll(list);
    })();
  },
  get(id: string): Issue | undefined {
    return parse<Issue>(db().prepare("SELECT data FROM issues WHERE id = ?").get(id) as { data: string } | undefined);
  },
  list(runId: string): Issue[] {
    return parseAll<Issue>(db().prepare("SELECT data FROM issues WHERE run_id = ?").all(runId) as { data: string }[]);
  },
};

export const tasks = {
  save(t: TaskResult) {
    db().prepare(`INSERT OR REPLACE INTO tasks (id, run_id, data) VALUES (?, ?, ?)`).run(t.id, t.runId, JSON.stringify(t));
  },
  list(runId: string): TaskResult[] {
    return parseAll<TaskResult>(db().prepare("SELECT data FROM tasks WHERE run_id = ?").all(runId) as { data: string }[]);
  },
};

/** Directory for a run's binary artefacts (screenshots, attention maps). */
export function runDir(runId: string): string {
  const dir = path.join(DATA_DIR, "runs", runId);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/** Path stored in records, relative to DATA_DIR with forward slashes; served by /api/files. */
export function relFile(runId: string, name: string): string {
  return `runs/${runId}/${name}`;
}

export function absFile(rel: string): string | null {
  const abs = path.resolve(DATA_DIR, rel);
  if (!abs.startsWith(DATA_DIR + path.sep)) return null;
  return abs;
}
