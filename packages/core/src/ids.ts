import { hex } from "./bytes.ts";

export function newId(prefix: string): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return `${prefix}_${hex(bytes)}`;
}
