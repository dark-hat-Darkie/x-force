import { describe, it, expect } from "vitest";
import { validateTransition, isTerminal } from "../../src/pipeline/state-machine.js";

describe("validateTransition", () => {
  it("allows valid transitions", () => {
    expect(() => validateTransition("parsing_issue", "creating_branch")).not.toThrow();
    expect(() => validateTransition("creating_branch", "coding")).not.toThrow();
    expect(() => validateTransition("creating_branch", "planning")).not.toThrow();
    expect(() => validateTransition("planning", "coding")).not.toThrow();
    expect(() => validateTransition("coding", "running_tests")).not.toThrow();
    expect(() => validateTransition("running_tests", "reviewing")).not.toThrow();
    expect(() => validateTransition("running_tests", "coding")).not.toThrow();
    expect(() => validateTransition("reviewing", "awaiting_human")).not.toThrow();
    expect(() => validateTransition("reviewing", "addressing_review")).not.toThrow();
    expect(() => validateTransition("reviewing", "merging")).not.toThrow();
    expect(() => validateTransition("addressing_review", "coding")).not.toThrow();
    expect(() => validateTransition("merging", "completed")).not.toThrow();
    expect(() => validateTransition("merging", "awaiting_human")).not.toThrow();
    expect(() => validateTransition("awaiting_human", "completed")).not.toThrow();
  });

  it("allows transitions to failed from any non-terminal state", () => {
    expect(() => validateTransition("parsing_issue", "failed")).not.toThrow();
    expect(() => validateTransition("creating_branch", "failed")).not.toThrow();
    expect(() => validateTransition("planning", "failed")).not.toThrow();
    expect(() => validateTransition("coding", "failed")).not.toThrow();
    expect(() => validateTransition("running_tests", "failed")).not.toThrow();
    expect(() => validateTransition("reviewing", "failed")).not.toThrow();
    expect(() => validateTransition("addressing_review", "failed")).not.toThrow();
    expect(() => validateTransition("merging", "failed")).not.toThrow();
    expect(() => validateTransition("awaiting_human", "failed")).not.toThrow();
  });

  it("rejects invalid transitions", () => {
    expect(() => validateTransition("parsing_issue", "reviewing")).toThrow(
      "Invalid state transition",
    );
    expect(() => validateTransition("coding", "awaiting_human")).toThrow(
      "Invalid state transition",
    );
    expect(() => validateTransition("reviewing", "running_tests")).toThrow(
      "Invalid state transition",
    );
  });

  it("rejects transitions from terminal states", () => {
    expect(() => validateTransition("completed", "coding")).toThrow("Invalid state transition");
    expect(() => validateTransition("failed", "coding")).toThrow("Invalid state transition");
  });
});

describe("isTerminal", () => {
  it("returns true for terminal states", () => {
    expect(isTerminal("completed")).toBe(true);
    expect(isTerminal("failed")).toBe(true);
  });

  it("returns false for non-terminal states", () => {
    expect(isTerminal("parsing_issue")).toBe(false);
    expect(isTerminal("coding")).toBe(false);
    expect(isTerminal("reviewing")).toBe(false);
    expect(isTerminal("awaiting_human")).toBe(false);
  });
});
