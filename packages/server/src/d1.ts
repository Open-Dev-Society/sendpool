import { type Db, bind } from "./db.ts";

export type D1Like = {
  exec(sql: string): Promise<unknown>;
  prepare(sql: string): {
    bind(...values: unknown[]): D1Statement;
  };
};

type D1Statement = {
  first<T>(): Promise<T | null>;
  all<T>(): Promise<{ results?: T[] }>;
  run(): Promise<unknown>;
};

export function openD1(database: D1Like): Db {
  return {
    async exec(sql) {
      await database.exec(sql);
    },
    async get<T>(sql: string, params: unknown[] = []) {
      const row = await database
        .prepare(sql)
        .bind(...bind(params))
        .first<T>();
      return row ?? undefined;
    },
    async all<T>(sql: string, params: unknown[] = []) {
      const result = await database
        .prepare(sql)
        .bind(...bind(params))
        .all<T>();
      return result.results ?? [];
    },
    async run(sql, params = []) {
      await database
        .prepare(sql)
        .bind(...bind(params))
        .run();
    },
  };
}
