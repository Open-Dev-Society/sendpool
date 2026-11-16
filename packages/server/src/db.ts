export type Db = {
  exec(sql: string): Promise<void>;
  get<T>(sql: string, params?: unknown[]): Promise<T | undefined>;
  all<T>(sql: string, params?: unknown[]): Promise<T[]>;
  run(sql: string, params?: unknown[]): Promise<void>;
};

export function bind(params: unknown[] = []): unknown[] {
  return params.map((value) => (value === undefined ? null : value));
}
