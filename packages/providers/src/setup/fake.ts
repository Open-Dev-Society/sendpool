// Only for the tests in this folder.
import type { ProviderCallContext } from "@opendevsociety/sendpool-core";
import { expect } from "vitest";
import { getSetup } from "./index.ts";

export type Answer = [status: number, body: unknown];
/** The answers per "METHOD path", in the order they are asked for. The last one repeats. */
export type Answers = Record<string, Answer | Answer[]>;
export type Sent = {
  call: string;
  body: unknown;
  headers: Record<string, string>;
};

export const HOOK = "https://pool.example.net/hooks/providers/one";

export function fake(kind: string, answers: Answers, over = {}) {
  const sent: Sent[] = [];
  const left = new Map(
    Object.entries(answers).map(([call, value]) => [
      call,
      Array.isArray(value[0]) ? ([...value] as Answer[]) : [value as Answer],
    ]),
  );
  const ctx: ProviderCallContext = {
    providerId: "one",
    secrets: { apiKey: "test-key", apiSecret: "test-secret" },
    config: {},
    now: new Date("2026-12-23T00:00:00Z"),
    fetch: async (input, init) => {
      const url = new URL(String(input));
      const call = `${init?.method} ${url.pathname}${url.search}`;
      const body = init?.body;
      sent.push({
        call,
        body:
          body instanceof FormData
            ? [...body.entries()].map(([key, value]) => `${key}=${value}`)
            : String(body ?? "").startsWith("{")
              ? JSON.parse(String(body))
              : (body ?? undefined),
        headers: init?.headers as Record<string, string>,
      });
      const queue = left.get(call);
      const answer = queue && queue.length > 1 ? queue.shift() : queue?.[0];
      if (!answer) throw new Error(`Unexpected call: ${call}`);
      return new Response(
        answer[1] === null ? null : JSON.stringify(answer[1]),
        { status: answer[0] },
      );
    },
    ...over,
  };
  const calls = () => sent.map(({ call }) => call);
  return { setup: getSetup(kind), ctx, sent, calls };
}

export const random = expect.stringMatching(/^[0-9a-f]{48}$/);
