export type Db = {
  exec(sql: string): Promise<void>;
  get<T>(sql: string, params?: unknown[]): Promise<T | undefined>;
  all<T>(sql: string, params?: unknown[]): Promise<T[]>;
  run(sql: string, params?: unknown[]): Promise<void>;
};

export function bind(params: unknown[] = []): unknown[] {
  return params.map((value) => (value === undefined ? null : value));
}

/** One statement per entry. Postgres and D1 cannot run the schema as one script. */
export function statements(script: string): string[] {
  return script
    .split(";")
    .map((part) => part.trim())
    .filter((part) =>
      part.split("\n").some((line) => {
        const trimmed = line.trim();
        return trimmed.length > 0 && !trimmed.startsWith("--");
      }),
    );
}
