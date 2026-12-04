# Codex

Codex only reviews pull requests of this repository on GitHub. Claude Code does the development, following `CLAUDE.md`.

## Code Review Rules

- Before reviewing, read `CLAUDE.md`, `.claude/rules/common.md`, `.claude/review/pr-review.md` and `SECURITY.md` in full, and every file under `.claude/rules/` whose `paths:` frontmatter matches a path the pull request changes. The review criteria, the finding grades and what is not a finding are in `.claude/review/pr-review.md`.
- Grade every finding by `.claude/review/pr-review.md`, then post it at the Codex priority it maps to: a P1 there is a P0 here, a P2 is a P1, whose text says "non-blocking" when that file does not let it block, and a P3 is not posted.
- Name the file and line, the rule the finding breaks and a fix. The review reports and never pushes, edits or resolves threads.
