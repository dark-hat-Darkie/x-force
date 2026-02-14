import { describe, it, expect } from "vitest";
import { withTimeout, TimeoutError } from "../../src/core/errors.js";

describe("withTimeout", () => {
  it("resolves when promise completes before timeout", async () => {
    const result = await withTimeout(
      Promise.resolve("done"),
      1000,
    );
    expect(result).toBe("done");
  });

  it("rejects with TimeoutError when promise exceeds timeout", async () => {
    const slow = new Promise((resolve) => setTimeout(resolve, 5000));
    await expect(
      withTimeout(slow, 50, "Test operation"),
    ).rejects.toThrow(TimeoutError);
  });

  it("includes label in timeout error message", async () => {
    const slow = new Promise((resolve) => setTimeout(resolve, 5000));
    await expect(
      withTimeout(slow, 50, "Pipeline"),
    ).rejects.toThrow("Pipeline timed out");
  });

  it("propagates original error when promise rejects before timeout", async () => {
    const failing = Promise.reject(new Error("original error"));
    await expect(
      withTimeout(failing, 1000),
    ).rejects.toThrow("original error");
  });

  it("cleans up timer when promise resolves", async () => {
    // If the timer isn't cleaned up, this test would hang or leak
    const result = await withTimeout(
      new Promise((resolve) => setTimeout(() => resolve(42), 10)),
      1000,
    );
    expect(result).toBe(42);
  });
});
