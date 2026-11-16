import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { type Db, bind } from "./db.ts";

export function openSqlite(filename: string): Db {
  if (filename !== ":memory:")
    mkdirSync(dirname(filename), { recursive: true });
  const database = new DatabaseSync(filename);
  if (filename !== ":memory:") database.exec("PRAGMA journal_mode = WAL");
  return {
    async exec(sql) {
      database.exec(sql);
    },
    async get<T>(sql: string, params: unknown[] = []) {
      const row = database.prepare(sql).get(...(bind(params) as never[]));
      return (row as T | undefined) ?? undefined;
    },
    async all<T>(sql: string, params: unknown[] = []) {
      return database.prepare(sql).all(...(bind(params) as never[])) as T[];
    },
    async run(sql, params = []) {
      database.prepare(sql).run(...(bind(params) as never[]));
    },
  };
}
