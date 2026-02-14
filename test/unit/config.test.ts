import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { loadConfig, resolveRepoConfig } from "../../src/core/config.js";

describe("loadConfig", () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), "xforce-test-"));
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  it("loads a valid config file", () => {
    const configPath = join(tempDir, "xforce.config.yaml");
    writeFileSync(
      configPath,
      `
version: "1"
repos:
  - owner: myorg
    name: myrepo
    defaultBranch: main
    testCommand: "npm test"
`,
    );

    const config = loadConfig(configPath);
    expect(config.version).toBe("1");
    expect(config.repos).toHaveLength(1);
    expect(config.repos[0].owner).toBe("myorg");
    expect(config.repos[0].name).toBe("myrepo");
    expect(config.repos[0].testCommand).toBe("npm test");
  });

  it("applies defaults correctly", () => {
    const configPath = join(tempDir, "xforce.config.yaml");
    writeFileSync(
      configPath,
      `
version: "1"
repos:
  - owner: myorg
    name: myrepo
    testCommand: "npm test"
`,
    );

    const config = loadConfig(configPath);
    expect(config.defaults.model).toBe("claude-sonnet-4-5-20250929");
    expect(config.defaults.maxTurns).toBe(25);
    expect(config.defaults.maxReviewCycles).toBe(3);
    expect(config.defaults.budgetPerTaskUsd).toBe(5.0);
    expect(config.defaults.labels.ready).toBe("xforce:ready");
  });

  it("overrides defaults with provided values", () => {
    const configPath = join(tempDir, "xforce.config.yaml");
    writeFileSync(
      configPath,
      `
version: "1"
defaults:
  maxTurns: 50
  budgetPerTaskUsd: 10.0
repos:
  - owner: myorg
    name: myrepo
    testCommand: "npm test"
`,
    );

    const config = loadConfig(configPath);
    expect(config.defaults.maxTurns).toBe(50);
    expect(config.defaults.budgetPerTaskUsd).toBe(10.0);
    // Non-overridden defaults should still be present
    expect(config.defaults.maxReviewCycles).toBe(3);
  });

  it("throws on invalid version", () => {
    const configPath = join(tempDir, "xforce.config.yaml");
    writeFileSync(
      configPath,
      `
version: "2"
repos:
  - owner: myorg
    name: myrepo
    testCommand: "npm test"
`,
    );

    expect(() => loadConfig(configPath)).toThrow("Invalid config");
  });

  it("throws on missing repos", () => {
    const configPath = join(tempDir, "xforce.config.yaml");
    writeFileSync(configPath, `version: "1"\nrepos: []\n`);

    expect(() => loadConfig(configPath)).toThrow("Invalid config");
  });

  it("throws on missing config file", () => {
    expect(() => loadConfig(join(tempDir, "nonexistent.yaml"))).toThrow("Config file not found");
  });

  it("interpolates environment variables", () => {
    process.env.TEST_WEBHOOK = "https://hooks.slack.com/test";
    const configPath = join(tempDir, "xforce.config.yaml");
    writeFileSync(
      configPath,
      `
version: "1"
repos:
  - owner: myorg
    name: myrepo
    testCommand: "npm test"
notifications:
  slack:
    webhookUrl: "\${TEST_WEBHOOK}"
`,
    );

    const config = loadConfig(configPath);
    expect(config.notifications?.slack?.webhookUrl).toBe("https://hooks.slack.com/test");
    delete process.env.TEST_WEBHOOK;
  });

  it("throws on missing environment variable", () => {
    delete process.env.NONEXISTENT_VAR;
    const configPath = join(tempDir, "xforce.config.yaml");
    writeFileSync(
      configPath,
      `
version: "1"
repos:
  - owner: myorg
    name: myrepo
    testCommand: "npm test"
notifications:
  slack:
    webhookUrl: "\${NONEXISTENT_VAR}"
`,
    );

    expect(() => loadConfig(configPath)).toThrow("NONEXISTENT_VAR is not set");
  });
});

describe("resolveRepoConfig", () => {
  it("merges repo config with defaults", () => {
    const config = loadConfigFromString(`
version: "1"
defaults:
  maxTurns: 25
  budgetPerTaskUsd: 5.0
repos:
  - owner: myorg
    name: myrepo
    testCommand: "npm test"
    maxTurns: 30
    budgetPerTaskUsd: 8.0
`);

    const resolved = resolveRepoConfig(config, "myorg", "myrepo");
    expect(resolved.maxTurns).toBe(30);
    expect(resolved.budgetPerTaskUsd).toBe(8.0);
    expect(resolved.maxReviewCycles).toBe(3); // From defaults
  });

  it("throws on unknown repo", () => {
    const config = loadConfigFromString(`
version: "1"
repos:
  - owner: myorg
    name: myrepo
    testCommand: "npm test"
`);

    expect(() => resolveRepoConfig(config, "other", "repo")).toThrow(
      "Repository other/repo not found",
    );
  });
});

function loadConfigFromString(yaml: string) {
  const tempDir = mkdtempSync(join(tmpdir(), "xforce-test-"));
  const configPath = join(tempDir, "xforce.config.yaml");
  writeFileSync(configPath, yaml);
  try {
    return loadConfig(configPath);
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
}
