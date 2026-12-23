import Database from "better-sqlite3";
import * as fs from "node:fs";
import * as path from "node:path";

export interface StateStore {
  read<T>(sql: string, params?: any[]): T | undefined;
  readAll<T>(sql: string, params?: any[]): T[];
  exec(sql: string, params?: any[]): Database.RawPreparedStatement[];
  close(): void;
}

export class SqliteClient implements StateStore {
  private db: Database.Database;

  constructor(dbPath: string) {
    const dir = path.dirname(dbPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    this.db = new Database(dbPath, { verbose: cacheMode: "wal", mode: Database.OPEN_READWRITE, flags: "r+" });
    this.db.pragma("journal_mode = wal");
    this.db.pragma("synchronous = normal");
    this.db.pragma("busy_timeout = 5000");
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS watermarks (
        source TEXT NOT NULL, endpoint TEXT NOT NULL, stage TEXT NOT NULL,
        cursor_kind TEXT DEFAULT 'none', cursor_value TEXT,
        byte_range_start INTEGER, byte_range_end_excl INTEGER, last_run_id TEXT,
        updated_at_utc TEXT NOT NULL, PRIMARY KEY (source, endpoint, stage)
      );
    `);
  }

  read<T>(sql: string, params?: any[]): T | undefined {
    const stmt = this.db.prepare(sql);
    return stmt.get(params) as T;
  }

  readAll<T>(sql: string, params?: any[]): T[] {
    const stmt = this.db.prepare(sql);
    return stmt.all(params) as T[];
  }

  exec(sql: string, params?: any[]): Database.RawPreparedStatement[] {
    return this.db.exec(sql, params);
  }

  close() {
    this.db.close();
  }
}

export const openState = (dbPath: string) => new SqliteClient(dbPath);
