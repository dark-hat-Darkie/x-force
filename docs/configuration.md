# X-Force Configuration Reference

X-Force is configured via a YAML file. The CLI looks for it in this order:

1. Path passed via `--config` flag
2. `xforce.config.yaml` in the current directory
3. `xforce.config.yml` in the current directory
4. `.xforce/config.yaml` in the current directory
5. `.xforce/config.yml` in the current directory

---

## Minimal Config

The smallest valid config — only the required fields:

```yaml
version: "1"

repos:
  - owner: "myorg"
    name: "myrepo"
    testCommand: "npm test"
```

Everything else uses defaults.

---

## Full Structure

```yaml
version: "1"              # Required. Must be "1".

defaults:                  # Optional. Global defaults for all repos.
  model: "..."
  reviewerModel: "..."
  maxTurns: 25
  maxReviewCycles: 3
  maxTestRetries: 2
  timeoutMinutes: 30
  budgetPerTaskUsd: 5.00
  branchPrefix: "xforce"
  labels:
    ready: "xforce:ready"
    inProgress: "xforce:in-progress"
    done: "xforce:done"
    failed: "xforce:failed"
  allowedTools:
    - Read
    - Write
    - Edit
    - Bash
    - Glob
    - Grep

repos:                     # Required. At least one repo.
  - owner: "..."
    name: "..."
    defaultBranch: "main"
    testCommand: "..."
    lintCommand: "..."
    buildCommand: "..."
    claudeMdPath: "..."
    maxTurns: 30
    maxReviewCycles: 2
    maxTestRetries: 1
    budgetPerTaskUsd: 8.00
    autoMerge: false
    allowedTools: [...]

notifications:             # Optional.
  slack:
    webhookUrl: "..."
    channels:
      success: "..."
      failure: "..."
  github:
    mentionOnFailure: [...]
    mentionOnReview: [...]
```

---

## Top-Level Fields

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `version` | `"1"` | Yes | Config schema version. Must be the string `"1"`. |
| `defaults` | object | No | Global defaults applied to all repos. See [defaults](#defaults). |
| `repos` | array | Yes | List of target repositories. Min 1. See [repos](#repos). |
| `notifications` | object | No | Notification integrations. See [notifications](#notifications). |

---

## `defaults`

Global settings that apply to every repository unless a repo provides its own override. Every field here has a built-in default, so the entire `defaults` section is optional.

| Field | Type | Default | Description |
|-------|------|---------|-------------|
| `model` | string | `"claude-sonnet-4-5-20250929"` | Claude model used by the **coding agent**. This is the agent that writes code. Use a more capable model (e.g. Opus) for complex tasks, or a faster one (Haiku) for simple tasks. |
| `reviewerModel` | string | `"claude-sonnet-4-5-20250929"` | Claude model used by the **reviewer agent**. This agent reviews PR diffs against the original spec. Can be a different model than the coder. |
| `maxTurns` | integer | `25` | Maximum conversation turns the coding agent gets per session. A "turn" is one user message + assistant response cycle. Higher = the agent can do more work but costs more. Must be > 0. |
| `maxReviewCycles` | integer | `3` | Maximum number of code-review-fix cycles. If the reviewer rejects the code, the coder gets another chance. After this many rejections, the pipeline fails. Range: 1-10. |
| `maxTestRetries` | integer | `2` | Maximum times the coder can retry fixing test failures within a single review cycle. If tests still fail after this many retries, the pipeline fails. Range: 0-5. |
| `timeoutMinutes` | integer | `30` | Total pipeline timeout. The entire run (clone + code + test + review) must complete within this time. Must be > 0. |
| `budgetPerTaskUsd` | number | `5.00` | Maximum API spend in USD per task. If the coding agent exceeds this budget, it stops and the pipeline fails. Must be > 0. |
| `branchPrefix` | string | `"xforce"` | Prefix for feature branches. Branches are named `<prefix>/<issue-number>-<slug>`. Example: `xforce/42-add-rate-limiting`. |
| `labels` | object | See below | GitHub labels used to track pipeline state. See [labels](#labels). |
| `allowedTools` | string[] | `[Read, Write, Edit, Bash, Glob, Grep]` | Tools the coding agent is allowed to use. These are Claude Code built-in tools. |

### `labels`

Labels are applied to GitHub issues and PRs to track pipeline state. The pipeline uses these to trigger workflows and communicate status.

| Field | Default | When applied |
|-------|---------|--------------|
| `ready` | `"xforce:ready"` | **You apply this** to an issue to trigger the pipeline. |
| `inProgress` | `"xforce:in-progress"` | Applied automatically when the pipeline starts. Removed when it finishes. |
| `done` | `"xforce:done"` | Applied to the issue and PR when the pipeline completes successfully. |
| `failed` | `"xforce:failed"` | Applied to the issue when the pipeline fails. |

### Available Tools

These are Claude Code's built-in tools that you can include in `allowedTools`:

| Tool | Purpose |
|------|---------|
| `Read` | Read file contents |
| `Write` | Create new files |
| `Edit` | Edit existing files (find-and-replace) |
| `Bash` | Run shell commands |
| `Glob` | Find files by pattern |
| `Grep` | Search file contents |
| `WebSearch` | Search the web |
| `WebFetch` | Fetch a URL |

Only list the tools you want the agent to have access to. For security-sensitive repos, you might remove `Bash` or `WebFetch`.

---

## `repos`

An array of target repositories that X-Force can operate on. Each entry defines a repo and optionally overrides global defaults.

### Required Fields

| Field | Type | Description |
|-------|------|-------------|
| `owner` | string | GitHub organization or user that owns the repo. Example: `"myorg"`. |
| `name` | string | Repository name. Example: `"frontend-app"`. |
| `testCommand` | string | Shell command to run the repo's test suite. Example: `"npm test"`, `"pytest"`, `"go test ./..."`. |

### Optional Fields

| Field | Type | Default | Description |
|-------|------|---------|-------------|
| `defaultBranch` | string | `"main"` | The repo's default branch. Feature branches are created from this. |
| `lintCommand` | string | — | Shell command to lint the codebase. Not currently used by the pipeline but reserved for future use. |
| `buildCommand` | string | — | Shell command to build the project. Not currently used by the pipeline but reserved for future use. |
| `claudeMdPath` | string | — | Path to a CLAUDE.md file in the target repo. When `settingSources` includes `"project"`, the coding agent reads this automatically from the repo root. Use this field to specify a non-standard path. |
| `autoMerge` | boolean | `false` | Whether to auto-merge the PR after reviewer approval (Phase 4 feature). When `false`, the PR is labeled and waits for human review. |

### Override Fields

These fields override the corresponding value in `defaults` for this specific repo:

| Field | Type | Inherits from |
|-------|------|---------------|
| `maxTurns` | integer | `defaults.maxTurns` |
| `maxReviewCycles` | integer | `defaults.maxReviewCycles` |
| `maxTestRetries` | integer | `defaults.maxTestRetries` |
| `budgetPerTaskUsd` | number | `defaults.budgetPerTaskUsd` |
| `allowedTools` | string[] | `defaults.allowedTools` |

If a repo does not specify one of these, the global default is used.

### Example: Multiple Repos

```yaml
repos:
  # Simple Node.js app — uses all defaults
  - owner: "myorg"
    name: "landing-page"
    testCommand: "npm test"

  # Complex backend — needs more turns and budget
  - owner: "myorg"
    name: "api-server"
    defaultBranch: "develop"
    testCommand: "npm run test:ci"
    lintCommand: "npm run lint"
    buildCommand: "npm run build"
    maxTurns: 40
    budgetPerTaskUsd: 10.00

  # Python microservice — different tools
  - owner: "myorg"
    name: "ml-service"
    testCommand: "pytest -x"
    lintCommand: "ruff check ."
    allowedTools:
      - Read
      - Write
      - Edit
      - Bash
      - Glob
      - Grep
      - WebSearch

  # Docs repo — restrict tools, small budget
  - owner: "myorg"
    name: "documentation"
    testCommand: "npm run build"
    budgetPerTaskUsd: 2.00
    allowedTools:
      - Read
      - Write
      - Edit
      - Glob
      - Grep
```

---

## `notifications`

Optional integrations for pipeline status notifications.

### `notifications.slack`

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `webhookUrl` | string | Yes | Slack incoming webhook URL. Supports env var interpolation: `"${SLACK_WEBHOOK_URL}"`. |
| `channels.success` | string | No | Channel for successful pipeline completions. |
| `channels.failure` | string | No | Channel for pipeline failures. |

### `notifications.github`

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `mentionOnFailure` | string[] | No | GitHub usernames/teams to @mention in issue comments when the pipeline fails. Example: `["@myorg/leads"]`. |
| `mentionOnReview` | string[] | No | GitHub usernames/teams to @mention when a PR is ready for human review. |

---

## Environment Variable Interpolation

Any string value in the config can reference environment variables using `${VAR_NAME}` syntax:

```yaml
notifications:
  slack:
    webhookUrl: "${SLACK_WEBHOOK_URL}"
```

The variable is resolved at config load time. If the variable is not set, the config loader throws an error.

This is primarily useful for secrets that should not be committed to the repo.

---

## Authentication

### Claude (AI Agents)

Both the coding agent and reviewer agent use the **Claude Agent SDK**, which runs Claude Code as a subprocess. This means they authenticate through your existing Claude Code login — **no `ANTHROPIC_API_KEY` needed**.

If you're on a Claude **Max plan**, just make sure you're logged in to Claude Code (`claude` in your terminal). The agents inherit your session.

If you're running in CI (GitHub Actions), you'll need to set `ANTHROPIC_API_KEY` as a secret, since there's no interactive login in CI. Get an API key from [console.anthropic.com](https://console.anthropic.com).

| Context | Auth method |
|---------|-------------|
| Local (Max plan) | Claude Code login — already set up if you use `claude` CLI |
| Local (API plan) | Set `ANTHROPIC_API_KEY` env var |
| GitHub Actions | Set `ANTHROPIC_API_KEY` as a repository secret |

### GitHub

| Variable | Required | How to get it |
|----------|----------|---------------|
| `GITHUB_TOKEN` | Yes | Create a [Personal Access Token](https://github.com/settings/tokens) with `repo` scope (read/write contents, issues, pull requests). In GitHub Actions, `${{ secrets.GITHUB_TOKEN }}` is provided automatically. |

For local usage:

```bash
export GITHUB_TOKEN="ghp_your_token_here"
```

---

## Config Resolution Order

When the pipeline runs for a specific repo, the final "resolved" config is built by:

1. Start with built-in defaults (from `src/core/constants.ts`)
2. Merge in `defaults` section from config file
3. For repo-specific overrides (`maxTurns`, `maxReviewCycles`, `maxTestRetries`, `budgetPerTaskUsd`, `allowedTools`), use the repo's value if present, otherwise fall back to the merged defaults

Fields that are **not** overridable per-repo: `model`, `reviewerModel`, `timeoutMinutes`, `branchPrefix`, `labels`. These are always global.

---

## Repo Identification

When the pipeline runs, it identifies which repo config to use based on:

1. **From issue URL**: `xforce run --issue https://github.com/myorg/myrepo/issues/42` extracts `owner=myorg`, `name=myrepo`
2. **From CLI flags**: `xforce run --repo myorg/myrepo --issue-number 42`
3. **From GitHub Actions**: `${{ github.repository }}` is split into owner/name

The extracted `owner/name` is matched against the `repos` array. If no match is found, the pipeline fails with a config error.
