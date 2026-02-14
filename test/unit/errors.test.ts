import { describe, it, expect } from "vitest";
import { withRetry, RetryableError } from "../../src/core/errors.js";

describe("withRetry", () => {
  it("returns immediately on success", async () => {
    let calls = 0;
    const result = await withRetry(
      async () => {
        calls++;
        return "ok";
      },
      { maxRetries: 3, baseDelayMs: 1, maxDelayMs: 10 },
    );
    expect(result).toBe("ok");
    expect(calls).toBe(1);
  });

  it("retries on failure and succeeds", async () => {
    let calls = 0;
    const result = await withRetry(
      async () => {
        calls++;
        if (calls < 3) throw new Error("fail");
        return "ok";
      },
      { maxRetries: 3, baseDelayMs: 1, maxDelayMs: 10 },
    );
    expect(result).toBe("ok");
    expect(calls).toBe(3);
  });

  it("throws after max retries", async () => {
    let calls = 0;
    await expect(
      withRetry(
        async () => {
          calls++;
          throw new Error("always fails");
        },
        { maxRetries: 2, baseDelayMs: 1, maxDelayMs: 10 },
      ),
    ).rejects.toThrow("always fails");
    expect(calls).toBe(3); // initial + 2 retries
  });

  it("calls onRetry callback", async () => {
    const retries: number[] = [];
    let calls = 0;
    await withRetry(
      async () => {
        calls++;
        if (calls < 3) throw new Error("fail");
        return "ok";
      },
      {
        maxRetries: 3,
        baseDelayMs: 1,
        maxDelayMs: 10,
        onRetry: (_err, attempt) => retries.push(attempt),
      },
    );
    expect(retries).toEqual([1, 2]);
  });

  it("respects RetryableError.retryAfterMs", async () => {
    let calls = 0;
    const start = Date.now();
    await withRetry(
      async () => {
        calls++;
        if (calls < 2) throw new RetryableError("retry", 50);
        return "ok";
      },
      { maxRetries: 3, baseDelayMs: 1000, maxDelayMs: 5000 },
    );
    const elapsed = Date.now() - start;
    // Should have used retryAfterMs (50ms) instead of baseDelayMs (1000ms)
    expect(elapsed).toBeLessThan(500);
  });
});
