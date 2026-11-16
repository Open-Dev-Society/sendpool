import postgres from "postgres";
import { type Db, bind } from "./db.ts";

export function openPostgres(url: string): Db {
  const sql = postgres(url, { max: 5, prepare: false });
  return {
    async exec(script) {
      for (const statement of script
        .split(";")
        .map((part) => part.trim())
        .filter(isSql)) {
        await sql.unsafe(statement);
      }
    },
    async get<T>(query: string, params: unknown[] = []) {
      const rows = await sql.unsafe(toPg(query), bind(params) as never[]);
      return (rows[0] as T | undefined) ?? undefined;
    },
    async all<T>(query: string, params: unknown[] = []) {
      const rows = await sql.unsafe(toPg(query), bind(params) as never[]);
      return rows as unknown as T[];
    },
    async run(query, params = []) {
      await sql.unsafe(toPg(query), bind(params) as never[]);
    },
  };
}

function toPg(query: string): string {
  let index = 0;
  return query.replace(/\?/g, () => `$${++index}`);
}

function isSql(statement: string): boolean {
  return statement.split("\n").some((line) => {
    const trimmed = line.trim();
    return trimmed.length > 0 && !trimmed.startsWith("--");
  });
}
