/** The only network access: an injectable fetch (REQ-EVI-003). Works in Node and in the browser. */
import type { z } from "zod";

export type Fetch = (url: string, init?: { headers?: Record<string, string> }) => Promise<{
  ok: boolean;
  status: number;
  headers: { get(name: string): string | null };
  text(): Promise<string>;
}>;

export class HttpError extends Error {
  constructor(
    readonly url: string,
    readonly status: number,
    readonly rateLimited: boolean,
  ) {
    super(rateLimited ? "GitHub's hourly request limit is used up" : `${new URL(url).hostname} returned ${status} for ${new URL(url).pathname}`);
  }
}

/** Turns any error into a short reason for a fact that was not collected (REQ-EVI-002). */
export function reasonOf(error: unknown): string {
  if (error instanceof HttpError) return error.message;
  if (error instanceof SyntaxError) return "the source returned something that is not JSON";
  if (error instanceof Error && error.name === "ZodError") return "the source returned data in an unexpected shape";
  return error instanceof Error && error.message ? error.message : "the source could not be reached";
}

export async function getJson<T>(fetch: Fetch, url: string, schema: z.ZodType<T>, headers: Record<string, string> = {}): Promise<T> {
  const response = await fetch(url, { headers });
  if (!response.ok) {
    const limited = response.status === 429 || (response.status === 403 && response.headers.get("x-ratelimit-remaining") === "0");
    throw new HttpError(url, response.status, limited);
  }
  return schema.parse(JSON.parse(await response.text()));
}

/** Tries again after a network error or a 5xx, so one hiccup doesn't cost a whole source (REQ-EVI-006). */
export function withRetry(fetch: Fetch, wait: (ms: number) => Promise<void>, tries = 3): Fetch {
  return async (url, init) => {
    for (let attempt = 1; ; attempt++) {
      try {
        const response = await fetch(url, init);
        if (response.status < 500 || attempt === tries) return response;
      } catch (error) {
        if (attempt === tries) throw error;
      }
      await wait(500 * 2 ** (attempt - 1));
    }
  };
}
