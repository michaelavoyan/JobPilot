import type { Database, Sqlite3Static } from "@sqlite.org/sqlite-wasm";

let sqlite3: Sqlite3Static | null = null;

export function setSqlite3(value: Sqlite3Static): void {
  sqlite3 = value;
}

function module(): Sqlite3Static {
  if (!sqlite3) throw new Error("sqlite was not initialized before the engine loaded");
  return sqlite3;
}

interface Statement {
  all(...params: unknown[]): Record<string, unknown>[];
  get(...params: unknown[]): Record<string, unknown> | undefined;
  run(...params: unknown[]): { changes: number; lastInsertRowid: number };
}

class StatementImpl implements Statement {
  constructor(
    private readonly db: Database,
    private readonly sql: string,
  ) {}

  private prepared() {
    const stmt = this.db.prepare(this.sql);
    return stmt;
  }

  all(...params: unknown[]): Record<string, unknown>[] {
    const stmt = this.prepared();
    try {
      if (params.length) stmt.bind(params as never);
      const rows: Record<string, unknown>[] = [];
      while (stmt.step()) rows.push(stmt.get({}) as Record<string, unknown>);
      return rows;
    } finally {
      stmt.finalize();
    }
  }

  get(...params: unknown[]): Record<string, unknown> | undefined {
    return this.all(...params)[0];
  }

  run(...params: unknown[]): { changes: number; lastInsertRowid: number } {
    const db = module();
    const stmt = this.prepared();
    try {
      if (params.length) stmt.bind(params as never);
      stmt.step();
      return {
        changes: Number(db.capi.sqlite3_changes(this.db.pointer!)),
        lastInsertRowid: Number(db.capi.sqlite3_last_insert_rowid(this.db.pointer!)),
      };
    } finally {
      stmt.finalize();
    }
  }
}

/** The subset of `node:sqlite`'s DatabaseSync the storage layer uses. */
export class DatabaseSync {
  private readonly db: Database;

  constructor(path: string) {
    const sqlite = module();
    this.db = path === ":memory:" ? new sqlite.oo1.DB(":memory:") : new sqlite.oo1.OpfsDb(path);
  }

  exec(sql: string): void {
    this.db.exec(sql);
  }

  prepare(sql: string): Statement {
    return new StatementImpl(this.db, sql);
  }

  close(): void {
    this.db.close();
  }

  /** A consistent snapshot of the whole database, for export. */
  export(): Uint8Array {
    return module().capi.sqlite3_js_db_export(this.db.pointer!);
  }
}
