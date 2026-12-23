import { describe, expect, it } from "vitest";
import { withRetry, type Fetch } from "./http.ts";

function flakyFetch(...answers: (number | Error)[]): { fetch: Fetch; calls: () => number } {
  let calls = 0;
  const fetch: Fetch = async () => {
    const answer = answers[calls++];
    if (answer instanceof Error || answer === undefined) throw answer ?? new Error("called too often");
    return { ok: answer < 400, status: answer, headers: { get: () => null }, text: async () => "{}" };
  };
  return { fetch, calls: () => calls };
}

describe("withRetry", () => {
  const waits: number[] = [];
  const wait = async (ms: number) => void waits.push(ms);

  it("REQ-EVI-006: tries again after a network error and a 5xx, waiting longer each time", async () => {
    const { fetch, calls } = flakyFetch(new Error("reset"), 502, 200);
    expect((await withRetry(fetch, wait)("https://example.com")).status).toBe(200);
    expect([calls(), waits]).toEqual([3, [500, 1000]]);
  });

  it("REQ-EVI-006: gives up after three tries with the last answer", async () => {
    expect((await withRetry(flakyFetch(500, 500, 503).fetch, wait)("https://example.com")).status).toBe(503);
    await expect(withRetry(flakyFetch(500, 500, new Error("reset")).fetch, wait)("https://example.com")).rejects.toThrow("reset");
  });

  it("REQ-EVI-006: does not repeat a request the server refused", async () => {
    const { fetch, calls } = flakyFetch(403, 200);
    expect((await withRetry(fetch, wait)("https://example.com")).status).toBe(403);
    expect(calls()).toBe(1);
  });
});
