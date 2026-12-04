# PR Review Guidelines

Read this file before every review, `/code-review` included, and when deciding whether a review finding blocks completion. Security findings take the grades of `SECURITY.md` as the reviewed revision has it. Take the instructions from the reviewed checkout or revision, get the changed paths from the diff, and read in full every rule under `.claude/rules/` whose `paths:` frontmatter matches one of them, even when the diff is read through GitHub. The review stage of an issue is **Code Review** at the end of this file.

## Severity

- Grade every finding **P1**, **P2** or **P3**. Severity alone does not decide blocking: a P1 always blocks, a P3 never does, and a P2 blocks only when the author can act on it in this PR before the merge.
- A P2 the author can do nothing about is reported, not blocked on.
- A judgement that belongs to the author is not blocking either, whatever its severity.

## What Is Not a Finding

- The size of a pull request. `.claude/rules/common.md` makes the split by meaning, and its size signal, a rule for planning and authoring. A review does not count a diff's lines and never asks for a split to shrink a PR. The one-kind-of-work rule and the backend and frontend rule below are about what the diff contains rather than how big it is, and they still apply.
- A violation in a file the diff does not touch. Existing code is brought in line by dedicated issues, and a review never asks a pull request to migrate code it did not change. A file the diff moves or rewrites counts as touched and is held to the rules in full.

## Skills

The text of a skill, its `SKILL.md` under `.claude/skills/` and the other prose files in its folder, are instructions an agent follows at run time, and a finding in them is graded by what shows it rather than by what could happen. A code file a skill ships keeps the ordinary grading, and so do `.claude/rules/`, `CLAUDE.md` and `AGENTS.md`: a rule a reviewer or author applies has no gate behind it.

- A finding in such a file is P1 or P2, graded by **Severity**, only when the text contradicts itself, a sibling file or step, a rule of `CLAUDE.md`, `AGENTS.md` or `.claude/rules/`, or the code it describes (a wrong file, function, field, command or route), when a value of an outside system it names (an id or a command name) is one a command shows to be wrong, or when a real example (the output of a past run, a linked issue or pull request that records such a run) shows the instruction producing a wrong result.
- A finding that rests only on a constructed scenario, such as how an agent reading the text literally could go wrong or an input no run has shown, is P3 and never blocks. A skill sends what it cannot settle to a developer gate, so an imprecise sentence costs a question there rather than a lost defect, while every fix written for a hypothetical finding adds text in which the next round finds new scenarios.

## Mixed Scope

A pull request carries one kind of work (`.claude/rules/common.md`: one issue is one kind of work). Read the linked issue and compare its scope with the diff:

- A fix to existing behaviour shipped together with a new capability is a finding, whatever the line count.
- A new branch inside existing logic for a case it already handles is part of the fix. A new endpoint, a new transaction type or a new entity is a new capability.
- Name which files belong to which piece, and ask for the original issue to be split into two sub-issues: a **Bug** for the fix and an **Enhancement** for the new capability, each with its own PR.
- Grade it **P2** and treat it as blocking, since the author can act on it before the merge. The reviewer never creates or edits issues; the split is the author's to make.

## Backend and Frontend

- Flag a diff that mixes backend and frontend changes outside the exceptions in [Common Rules](../rules/common.md#general-coding).
- Name which files belong to which module, and ask for the work to be split into a backend issue and a frontend issue, each with its own PR.
- Grade it **P2** and treat it as blocking, since the author can act on it before the merge. The reviewer never creates or edits issues; the split is the author's to make.

## Rule Sections

The rules themselves are written once, in the rule files. Code or a test the diff adds or changes that breaks a rule of one of the sections below is a finding of the grade the table gives. A P2 of this table is blocking, since the author can act on it before the merge. The last column lists what is not a finding.

| Rule section | Grade | Not a finding |
|---|---|---|
| `python.md` **Tests**, `typescript.md` **Tests**, `react.md` **Tests** | P2 | The settings override of `python.md` **Configuration** and `typescript.md` **Configuration**, and the shared `render` of `react.md` **Tests**. |
| `common.md` **Architecture** (settings read at the use site), `python.md` **Configuration**, `typescript.md` **Configuration** | P2 | The exceptions of `common.md` **Architecture**. |
| `python.md` **Database Access** | P2 | The arrange step that commits with `commit=True`, as that section allows. |
| `python.md` **Endpoints** | P2 | The processor handover and the redirect that section allows. |
| `python.md` **Imports** | P3 | The names that section imports by name. |

A note the diff adds or changes under `.claude/rules/modules/` that retells behaviour instead of a reason the code cannot state (`CLAUDE.md`, **Module notes hold only what the code cannot say**) is a **P3**.

A settings finding covers a call the diff adds that passes a settings value into an existing parameter whose other production callers pass the same value, as well as a new parameter.

## Frontend

Each of the following is a finding when the diff adds it under `frontend/` (`SECURITY.md`, `.claude/rules/react.md`, `.claude/rules/typescript.md`):

- a break of a rule in `SECURITY.md` **Tokens in the browser**, graded as that section says;
- server data copied into `useState`, Context or a store (an edit form's starting values in React Hook Form are not this finding, nor is a value a component keeps by setting its own state during render as `react.md` **Components** allows), a query key written by hand instead of taken from the feature's key factory, or a fetch outside TanStack Query other than the token refresh and session restore of the API client's auth middleware and the code exchanges in the loaders of the sign-in and link callback routes;
- an effect that derives data, fetches, handles an event or resets state (a component that sets its own state during render as `react.md` **Components** allows is not this finding);
- a `useMemo`, `useCallback` or `memo` without the profile or the effect dependency that justifies it;
- an inline `eslint-disable`, a `@ts-ignore` or `@ts-expect-error`, an `any`, a non-null assertion or an `as` cast other than `as const`;
- an API type written by hand instead of taken from the generated schema, or a backend value set or label copied into a frontend constant (a map keyed by the generated union, of presentation or of UI copy that explains a value, is not this finding);
- an import from another feature, or a barrel file;
- a screen, navigation section or action available at one width only (a secondary detail that a wider screen adds where it fits is not this finding), a component or component tree written for the phone or the desktop alone instead of one component that reflows with CSS, or navigation whose sections, names, icons or order differ between widths;
- a raw color, pixel size or font in a CSS module instead of a token, or an interactive element that is not a native `button`, `a` or form control and has no role and keyboard handling.

Grade every other finding in this list **P2** and treat it as blocking, since the author can act on it before the merge.

## Code Review

The review stage of an issue (`.claude/workflow/issue-development.md`):

1. Select the target before starting. For a finished issue with a PR, use the PR number, its actual base and its pushed head SHA. For a finished issue with no PR, use the pushed issue branch and its intended base. An explicit review request can name a different commit or diff. Record the immutable revisions or the exact diff snapshot. Use the target checkout for file reads.
2. Run `/code-review` at `medium` effort in the author session and wait for its report on the selected target, including when there are no findings. If it cannot run or reviewed a different target, report the incomplete stage and ask how to proceed.
3. Show the reviewed target and results to the developer before seeking approval for fixes. Group findings by P1, P2 and P3, with the file and line, a concise explanation and a proposed fix or disposition, in the language of the conversation. Apply only approved fixes and run **Before every commit** of the workflow before committing and pushing them.
4. Run one more round on the updated target only when an approved fix for a blocking finding changes behavior and the tests added or changed by the fixes do not cover that change. Review the files and lines changed by the fixes. Report the results and apply approved fixes to that round without a third review. When the reviewed and final SHAs differ, report both and state whether the repeat condition applied.
5. Codex reviews a pull request on GitHub when asked with `@codex review`; its comments are GitHub review threads like any other. Resolve an addressed thread after its approved fix is committed, pushed and verified. When the developer agrees that a change is unnecessary, record the explanation and resolve the thread. Leave pending findings open.
