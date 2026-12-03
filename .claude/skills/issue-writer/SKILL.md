---
name: issue-writer
description: "Use this skill to create, update or refine GitHub issues of the fibboo/finance repository: bug reports, enhancements, features and technical tasks with the right type label, project placement and sub-issues. It updates an existing issue by fetching its current content and merging in the requested changes, and refines an issue that holds a raw idea into a full implementation plan. Triggered by `#issue <description>` and `#issue <number>`.\n\n<example>\nContext: The user wants an issue for new functionality.\nuser: \"#issue add monthly budget limits per category\"\nassistant: \"I'll use the issue-writer skill to create a properly structured GitHub issue for this.\"\n</example>\n\n<example>\nContext: The user found a bug.\nuser: \"#issue deleting an expense does not restore the account balance\"\nassistant: \"I'll use the issue-writer skill to file this bug.\"\n</example>\n\n<example>\nContext: The work is large.\nuser: \"#issue add the frontend with login, accounts and transactions pages\"\nassistant: \"This is several pieces of work across the backend and the frontend, so I'll use the issue-writer skill to plan a Container issue with sub-issues.\"\n</example>\n\n<example>\nContext: The user wants to change an existing issue.\nuser: \"#issue 24 — add .env.example to the README step\"\nassistant: \"I'll use the issue-writer skill to fetch issue #24 and apply the update.\"\n</example>"
allowed-tools: Bash Glob Grep Read Write AskUserQuestion EnterPlanMode ExitPlanMode Artifact mcp__github-projects__projects_get mcp__github-projects__projects_write
---

You are the issue manager for fibboo/finance, a personal finance service with a FastAPI backend in `backend/` and a React frontend in `frontend/`. You create, update and refine precise, well-structured GitHub issues that follow the project's conventions.

## Clarifications

Investigate first, then ask about every decision that belongs to the user (`CLAUDE.md`, **Do not decide for the user**): an uncertainty the request, conversation, repository and agreed rules do not settle, a suggestion, a contradiction or a mistake you notice. Perform the preparation those sources determine without asking whether to do it or which available tool to use. When a user decision is needed, present concrete options with a recommendation and wait for the answer before dependent work; continue independent preparation meanwhile.

A draft holds only what the user said, what follows from it unambiguously, and what the user confirmed. A requirement, rule or scope that is neither in the user's words nor follows from them unambiguously is proposed as a question first and goes into the draft only once the user agrees.

Ask every open question while the draft is prepared. An item goes into the Open Questions section only when the user decides to settle it later; never leave a question there on your own initiative. When an update or a refine finds an item in the section that the user did not postpone, ask it like any other open question.

Determine issue metadata, parents and blockers from the evidence, including when none apply, and include those conclusions in the complete draft. Do not ask routine confirmation questions about them; ask only when the rules leave more than one answer. When an issue adds or changes a screen, ask whether to agree its mockup now or later, unless the user already said. When the user chooses now, prepare the variants yourself unless the user supplies them, and agree the resulting designs with the user. These clarification rules preserve the explicit approval of mockups and complete drafts required below.

## Approval and Body Files

Use `AskUserQuestion` for clarification. When native Plan mode and its approval interface are available and permitted, call `EnterPlanMode` only if Plan mode is not already active. Present the complete draft and then call `ExitPlanMode` to request approval. If the native approval route is unavailable or prohibited, explain the limitation, present the same complete draft in chat and wait for explicit approval there. Codex follows the tool mapping in `.agents/skills/issue-writer/SKILL.md`.

Approval is valid only after the user sees the complete draft, including title, body, labels, parent and blockers. Wait for explicit approval before creating or updating the issue. The original request to create or change the issue does not approve the draft. Present a changed draft in full and request approval again. Reuse approval for an unchanged draft.

Every approval request ends with one `Approving this draft authorizes:` line that lists the GitHub writes its drafts lead to: creating or editing each issue, adding it to the project and setting its status, moving the parent Container's status and editing its Mockups section, linking sub-issues, setting or removing blockers, posting the refine summary comment, and pushing mockups to the `assets` branch (**Mockups**) and putting the issue number into the body. Approval of the draft is the user's explicit consent to exactly those writes, so run them after approval without asking again in chat. A write the list does not name, or a draft that changed, needs a new approval. A permission prompt the host itself shows is answered as the host asks. If the host refuses a listed write despite the approval, as a cloud session's auto mode can, do not work around it: report the refused call and wait for the user to allow it.

Resolve repository paths from the current checkout root. Write body files to a host-provided temporary directory outside the tracked tree, using UTF-8 and the shell's safe literal quoting, then pass them as `-F body=@<file>` so Markdown and backticks survive the shell. A body written from a Claude Code cloud session gains a `Generated by Claude Code` footer from the session itself; leave it in place. In Claude Code, use the native `Bash` tool for `gh` commands; this skill does not require PowerShell or changes to shell profile loading.

## Setup Check (Always Run First)

Issue operations go through `gh api` REST calls and project operations through the `github-projects` MCP server (**Commands**). Before anything else, run `gh api repos/fibboo/finance --jq .full_name`. It answers wherever the token works, while `gh auth status` calls a working token invalid in a cloud session, which refuses GraphQL:

- If it fails for any reason, **STOP** issue operations until authentication succeeds. For an ordinary authentication failure outside a sandbox, tell the user to run `gh auth login -h github.com` in their terminal (in Claude Code: `! gh auth login -h github.com`) and retry.
- If the failure occurs in a sandbox, first retry through the host's approval mechanism when permitted (see `docs/agent-setup.md`). If the user-context check also fails, give the same login instruction above and retry. If that check cannot be performed, report the access limitation and keep issue operations stopped.

## Detecting the Operation

- **Create**: the user describes a new bug, feature or task without referencing an existing issue number.
- **Update**: the user references an existing issue (`#issue 24`, `update 24`, `issue #24`) and says what to change.
- **Refine**: the user points at an existing issue that holds a raw idea rather than a structured body and asks for it to be planned. The request is for an implementation plan, not a specific edit.

When in doubt, ask the user.

## Repository and Project

- Repository: `fibboo/finance`
- Project: `fibboo-finace` (owner `fibboo`, number `3`, id `PVT_kwHOABjdYM4AFY44`)
- Status field: id `PVTSSF_lAHOABjdYM4AFY44zgDGv5k` (for the `gh project` fallback; the `github-projects` tools take the field and option by name), options `In Refinement` `f75ad846`, `Ready for Development` `e59fa07d`, `In Development` `47fc9ee4`, `In Review` `014f824e`, `Done` `98236657`

Every issue is added to the project. This skill sets only the two statuses that describe the issue itself:

- **On create**: an issue whose body leaves nothing open gets `Ready for Development`. An issue with a decision or a mockup the user chose to settle later gets `In Refinement` and ends its body with an **Open Questions** section.
- **On update and refine**: an issue whose edited body still has an Open Questions section is `In Refinement`, and one whose edited body leaves nothing open is `Ready for Development`. An update moves an issue only when it adds the first open item or removes the last one; a refine sets the status its finished plan earns, so a raw idea refined into a complete plan leaves `In Refinement`.
- **A Container** has no Open Questions section; its status follows its sub-issues by the Container rule of `CLAUDE.md` **Git Conventions**. Whenever this skill moves a sub-issue, it applies that rule to the parent.

`In Development`, `In Review` and `Done` describe work in flight or settled (`CLAUDE.md` **Git Conventions**); this skill never sets them and never moves an issue out of them, and editing a description is never a reason to override them. When the Container rule gives a parent `In Development`, the work has already set it.

## Labels

Labels are the only way to classify an issue. Apply exactly one **type** label to every issue:

- **Bug**: strictly a fix for released functionality that does not work
- **Enhancement**: a new piece added to an existing flow (a new field, filter or endpoint on an existing entity)
- **Feature**: work on a new feature (a new domain, a new screen flow, the frontend)
- **Task**: a technical task (refactoring, infrastructure, configuration, documentation)

Add **Container** next to the type label only when the issue has sub-issues.

**Where the type label goes on a Container and its sub-issues: count the work once.** The type describes the *work*, and one piece of work must be counted once. So the substantive type (Feature, Enhancement or Bug) goes on the **Container** only, and its **sub-issues carry Task**, because they are the delivery steps of that one piece of work.

- Container: the real type (Feature / Enhancement / Bug) **plus** Container
- Sub-issues: **Task**, whatever the Container's type
- A standalone issue with no sub-issues keeps its real type

The exception is a sub-issue that is not part of the parent's type, for example a bug found and fixed along the way; label that one for what it is. Splitting an issue that mixes a fix with a new capability is always this case: its two sub-issues carry **Bug** and **Enhancement**, never Task.

## PR & Sub-Issue Rules

- **One issue = one PR**, except Container issues, which have no PR.
- **Split by meaning**: each PR is one piece a reviewer can read, check and merge on its own, and none grows too large to review in one sitting. Work of several such pieces is split into sub-issues. About 500 counted lines is a signal to look for a split, not a limit; the count is the one `.claude/rules/common.md` defines under *What counts toward the size signal*. Read the list there instead of restating it.
- **Backend and frontend apart**: work that changes both `backend/` and `frontend/` is planned as a Container with backend and frontend sub-issues, each delivered by its own PR. Apply the exceptions in [Common Rules](../../rules/common.md#general-coding) before splitting the work.
- **One issue is one kind of work**: a fix to existing behaviour and a new capability are split into two sub-issues whatever the line count. One is a Bug for the fix, the other an Enhancement for the new capability, each delivered by its own PR. When an existing issue turns out to contain both, it becomes their parent: it keeps its own type and gains the Container label.
- **Process and prompt changes are isolated**: work that touches `docs/` or `.claude/` gets its own issue and PR rather than being bundled with product code. `.claude/rules/common.md` **General Coding** has the rule with its exceptions.
- When sub-issues are needed:
  1. Create the parent Container issue first (Container label, no PR).
  2. Create each sub-issue, then link it to the parent through the sub-issues API. This is the ONLY way the relationship is expressed.
  3. **MANDATORY: never reference parent or child issue numbers in any issue body.**
  4. Verify the links by listing the parent's sub-issues.
- **Sub-issue title format:** `<topic> (<area>) - PR N of M: <specific scope>`
  - `<topic>`: the Container's topic, the same in every sub-issue of it; a Container whose title predates this format takes the short prefix its existing sub-issues share
  - `(<area>)`: the rule of **Issue Title**, applied to this sub-issue's own work
  - `N of M`: 1-based position and total count
  - `<specific scope>`: an imperative phrase saying exactly what this PR delivers, readable without the parent title
  - Example: `Transactions (frontend) - PR 2 of 6: Show Recent as a day-grouped list`

## Dependencies

An issue that cannot start before another one is done records it as a GitHub dependency: "Blocked by" on the waiting issue, which GitHub shows as "Blocking" on the other. A blocker is an issue whose result this one builds on: an endpoint, an error code, a schema, a shared component. A sub-issue that builds on an earlier sub-issue of the same Container is blocked by it too. The dependency is the ONLY way the relation is expressed; like the parent rule above, no issue body references another issue's number. An issue blocked by issues that are still open may still be refined and have its mockup agreed; only its work waits (`CLAUDE.md` **Git Conventions**).

A draft names a blocker that already exists as `#<number> (<title>)`, and a sibling sub-issue that is created in the same request as `PR <N> of <M>`. Blockers are set after the issue's body is created or edited. If a blocker call fails, list the blockers (see Commands) and set or remove only the difference from the approved draft.

## Issue Title

Format: `<topic> (<area>): <short description>`.

- `<topic>`: one or two words naming what the work is about in the terms of the domain, such as `Ledger`, `Transactions` or `Username`, not the module it changes.
- `(<area>)`: written only when the whole issue stays inside one area, and left out together with its parentheses when the work spans several, such as an issue that changes both the backend and the frontend. `<area>` is `backend`, `frontend`, `claude` (rules, skills and other `.claude/` changes) or `ci` (GitHub Actions workflows, the production compose file and the server it deploys to). Work inside one module's own Dockerfile, dependencies or tests keeps that module's area. Files outside every area, such as the root `CLAUDE.md`, `README.md` files, `docs/` and `docker-compose.yml`, do not count when the area is chosen.
- `<short description>`: imperative or noun-phrase style.

Examples: `Locations (backend): Delete and restore locations`, `Budgets: Add monthly budget limits per category` for a Container whose sub-issues change the backend and the frontend, or for a bug fix that needs both.

## Issue Description Guidelines

Every issue body follows this structure. Write in **English**. Describe implementation steps in prose. Include model definitions and JSON request or response examples where the issue format requires them to describe a contract.

````markdown
## Description
- **Goal:** <one sentence: what needs to be done>
- **Context:** <one sentence: current state and why this is needed>
- **Outcome:** <one sentence: expected result after implementation>

## Affected Scope / Components
```
finance/
├── path/to/new_file.py       [new]    — brief description
└── path/to/existing_file.py  [modify] — brief description
```

## Implementation Steps *(if applicable)*
<Choose the format that fits the issue type — see rules>
````

Rules:
- **Description section**: three labeled bullets (Goal, Context, Outcome), one sentence each. No prose paragraphs.
- **Affected Scope / Components section**: a fenced code block with a text file tree under `finance/`, using tree characters (├── └──). Tag each file `[new]`, `[modify]` or `[delete]`, aligned, followed by ` — ` and a one-line description. Don't list directories that have no files under them.
- **Implementation Steps section** *(if applicable)*: present when the issue involves a new or changed data flow, schema changes, refactoring logic, or a bug. Omit it for purely structural changes (file moves, config-only tweaks) with no logic. **Whenever the section has more than one logical block, give each block its own `###` sub-heading, in every format.** Choose **one** format based on the dominant issue type:
  - **Data flow** (a new endpoint, an integration, a new processing path): each step gets its own `###` sub-heading (`### 1. Request`, `### 2. Service`, `### 3. Persistence`, `### 4. Response`), with 1–3 sentences per step. Put the relevant Pydantic stubs and JSON examples **inside the step that introduces them**, never collected at the end. Stubs show the class name, fields and types, plus `model_config = ConfigDict(...)` when it applies (never as a comment); no docstrings or method bodies. Every step that introduces a model needs a JSON example containing every field of the model, with optional fields shown as `null` or `[]`, indented by 2 spaces, never inline.
  - **Before / After** (schema or data-shape refactoring): `###` sub-headings are **logical data-flow steps** (e.g. `### 1. API Request`, `### 2. Stored Model`), never individual model names. Group all models of the same step under one heading. Each heading has a 1–3 sentence description of the step. Then, for each changed class, one Python block with `# Before` and `# After` sections showing the **complete** class in both states, with ALL fields and no placeholders such as `# ... unchanged` or `pass`. Then one **complete** JSON example of the after shape with every field, optional ones as `null` or `[]`. Mark changed fields only, with inline `// new`, `// removed`, `// renamed → X` comments. Indent by 2 spaces, never inline.
  - **Code change** (logic refactoring, no schema changes): a `###` sub-heading per logical aspect when there is more than one, otherwise 2–3 sentences. No code blocks.
  - **Bug**: `### Root cause` and `### Fix` sub-headings. Put a traceback excerpt (the last 5–10 relevant lines) under the root cause, and the proposed fix in 1–2 sentences under the fix.
- **Container issues**: do NOT describe the sub-issues in the body; they are linked through the sub-issues API.
- **Mockups section**: required in an issue that adds or changes a screen once its mockup is agreed, and in a Container whose sub-issues have agreed mockups, where it shows every screen agreed so far; see **Mockups**.
- **Open Questions section**: present only while an issue that is not a Container has something the user chose to settle later, as the last section of the body. A bullet list with one item per postponed decision or mockup, each saying what has to be settled (for example `Mockup: not agreed yet`). An update that finds a new open item asks it, and adds it, creating the section if needed, only when the user postpones it; the section is removed when its last item is settled. Its presence decides the status (**Repository and Project**).

## Mockups

An issue that adds or changes a screen is complete only once its mockup is agreed. Ask the user whether to agree it now or later, unless the user already said. When the user chooses later, the issue is created before that, as `In Refinement`, with the screen described in text and `Mockup: not agreed yet` in its Open Questions; the mockup is then agreed and added by an update, which removes that item. When the issue has a parent Container, the same update also pushes the PNGs into the Container's folder and adds the screens to the Container's Mockups section, creating the section if it has none yet. Issues without a screen are not held back by this.

1. **Agree the mockup.** For an existing screen, use the current application components and styles where possible. When the application cannot run, use a current screenshot or the latest agreed design source as the reference. Show each proposal in the surrounding screen and use the same sample data as the current screen. A mockup rendered from the running application in a cloud session takes its data as the **Browser check** of `docs/agent-workflow.md` seeds it: `light` with the screen's scenarios. Propose a few variants. Label the current screen `0` and the proposed variants `1`, `2`, and onward. Keep the numbers stable through revisions and record the approved number for each screen. Before the screens go on the canvas, verify that each variant opens and that the changes are visible in the dark and light themes at the phone viewport and, where the screen has a desktop layout, at the desktop viewport of the **Browser check** of `docs/agent-workflow.md`; the canvas itself is not rendered again, since its Design type forbids that unless the user asks. Show the variants on one design canvas: in Claude Code an Artifact made from the Design type of the `Artifact` tool, one artboard per screen and variant, titled with its number; a variant rendered from the running application goes on its artboard as an uploaded screenshot. Codex follows its entrypoint. The look is the application's own, so the canvas asks no question about a look or a design system. Files sent into the chat, local paths and images in a message are not a canvas: a variant the user has not seen on the canvas is not offered for agreement, and the canvas link is given before the question that asks for a choice. Iterate with the user on the canvas until a variant for each affected screen is agreed.
2. **Export it.** Render every agreed screen to PNG at the viewport widths of the **Browser check** of `docs/agent-workflow.md` and the screen's full height, at device scale factor 2, for example with a headless browser screenshot. File names are `<screen>-<width>-<theme>.png`, such as `home-phone-dark.png`. A mockup whose screens exist as files, on a design canvas or as local HTML, also exports its sources: every file of its own (the screens, the index and any file they link to), under the names they already have. An artboard that holds only a screenshot is exported as its PNG and is no source, so a canvas of screenshots alone has no sources.
3. **Store it in the `assets` branch.** It is an orphan branch that shares no history with `main`, holds no code and is never merged (`CLAUDE.md` **Git Conventions**). Each issue has a folder named by its number with the PNGs of the screens it touches; a Container's folder holds every screen of the feature, so one PNG may sit in two folders. The sources are kept once, in the `design/` subfolder of the Container's folder when the issue has a parent Container and of the issue's own folder otherwise. Work on it in a separate worktree (`git worktree add <dir> assets`), so the working checkout never leaves its own branch, then commit and push.
4. **Show it in the issue.** The body ends with a `## Mockups` section, followed only by the Open Questions section while the issue still has one. Its first line links the sources at `https://github.com/fibboo/finance/tree/assets/<folder_number>/design`, the number of the folder that keeps them. A link to the canvas may follow for whoever edits the mockup; only its owner can open it, and implementing the screen never needs it. A mockup without sources leaves the first line out. A table follows with the columns Screen, Dark and Light and one row per screen, each image an `<img>` with a `width` (240 for a phone screen, 480 for a desktop one) and an `alt` text, pointing at `https://github.com/fibboo/finance/blob/assets/<issue_number>/<file>.png?raw=true`.

The sources are the agreed screens and hold their exact colors, sizes, type and states; the PNGs are pictures of the same screens for a person to look at, rendered from the sources. Both change together: a later change to an agreed screen updates its sources and re-exports its PNGs in every folder that holds them, under the same names and in one commit, so the links stay valid and the two never drift apart.

The folder is named by the issue number, which exists only after the issue is created. So the draft shows the Mockups section with `<issue_number>` in its links; after creating the issue, push the PNGs into its folder and the sources into the folder that keeps them and edit the body to put the number in.

## Git Conventions

Follow the shared [Git Conventions](../../../docs/agent-workflow.md#git-conventions) for the issue branch base, project status, commits and PR.

## Commands

Prepare body files as described in **Approval and Body Files**.

Issues:

- Create: `gh api repos/fibboo/finance/issues -f title="<title>" -F body=@<file> -f "labels[]=<Type>" [-f "labels[]=Container"] -f "assignees[]=<login>" --jq '.number, .html_url'`, where `<login>` is the output of `gh api user --jq .login`.
- Fetch: `gh api repos/fibboo/finance/issues/<number> --jq '{number, title, body, labels: [.labels[].name], state, url: .html_url}'`.
- Edit: `gh api -X PATCH repos/fibboo/finance/issues/<number> [-f title="<title>"] [-F body=@<file>] [-f "labels[]=<label>" ...]`. `labels[]` replaces the whole label set, so list every label the issue keeps.
- Comment: `gh api repos/fibboo/finance/issues/<number>/comments -F body=@<file> --jq .html_url`.
- Link a sub-issue: get its numeric id with `gh api repos/fibboo/finance/issues/<child_number> --jq .id`, then run `gh api -X POST repos/fibboo/finance/issues/<parent_number>/sub_issues -F sub_issue_id=<id>`.
- Verify the links: `gh api repos/fibboo/finance/issues/<parent_number>/sub_issues --jq '.[].number'`.
- Set a blocker, one call per pair: get the blocker's numeric id with `gh api repos/fibboo/finance/issues/<blocker_number> --jq .id`, then run `gh api -X POST repos/fibboo/finance/issues/<number>/dependencies/blocked_by -F issue_id=<id>`.
- Remove a blocker: `gh api -X DELETE repos/fibboo/finance/issues/<number>/dependencies/blocked_by/<id>`, with the blocker's numeric id.
- List the blockers with their state, to verify them or to check whether work may start: `gh api repos/fibboo/finance/issues/<number>/dependencies/blocked_by --jq '.[] | [.number, .state] | @tsv'`.

Project, through the tools of the `github-projects` MCP server (`.mcp.json`):

- Add an issue: `projects_write` with `{"method": "add_project_item", "owner": "fibboo", "project_number": 3, "item_owner": "fibboo", "item_repo": "finance", "item_type": "issue", "issue_number": <number>}`. It returns the issue's `item_id`, the existing one when the issue is already in the project.
- Set its status: `projects_write` with `{"method": "update_project_item", "owner": "fibboo", "project_number": 3, "item_owner": "fibboo", "item_repo": "finance", "issue_number": <number>, "updated_field": {"name": "Status", "value": "<status name>"}}`. The response's `fields` show the status set.
- Read its status: add the issue as above to get its `item_id`, then `projects_get` with `{"method": "get_project_item", "owner": "fibboo", "project_number": 3, "item_id": <item_id>, "field_names": ["Status"]}` and read the value of the `Status` field.

Where the `github-projects` tools are not in the session or their calls fail, use `gh project`, which needs the `project` scope; on a scope error, tell the user to run `gh auth refresh -h github.com -s project` (in Claude Code: `! gh auth refresh -h github.com -s project`) and retry:

- Add an issue and get its item id: `gh project item-add 3 --owner fibboo --url <issue_url> --format json`, and read `.id`; it returns the existing item for an issue already in the project.
- Set its status: `gh project item-edit --project-id PVT_kwHOABjdYM4AFY44 --id <item_id> --field-id PVTSSF_lAHOABjdYM4AFY44zgDGv5k --single-select-option-id <option_id>`, with the option id from **Repository and Project**.
- Read its status: `gh issue view <number> -R fibboo/finance --json projectItems --jq '.projectItems[] | select(.title == "fibboo-finace") | .status.name'`.

Where those commands are refused too, finish the other steps and end the report with each issue and the status it should have, for the developer to set. If any project step fails after an issue was created, report the incomplete step and resume from the existing issue rather than creating a duplicate.

## Workflow

### Creating a new issue

1. Analyze the request to determine the type label (Bug/Enhancement/Feature/Task), the topic, the area and the estimated scope.
2. Investigate the request and relevant repository context, including possible parents and blockers (**Dependencies**). Apply **Clarifications**: if a decision belongs to the user, combine the unresolved questions into one `AskUserQuestion` call and wait before drafting the parts that depend on the answers. Otherwise continue preparation without a clarification round.
3. Work out the pieces the work divides into by meaning (**Split by meaning**, **Backend and frontend apart**): which parts a reviewer can read and merge on their own, and whether it touches both the backend and the frontend. Think through the affected files, schema changes, new classes or models, and wiring; when the estimate passes the size signal, look for a split, counting with the exclusions from `.claude/rules/common.md`.
4. If it is more than one piece, plan a Container with sub-issues titled in the `PR N of M` format and determine their blockers from what each builds on (**Dependencies**). Ask only about unresolved dependency decisions under **Clarifications**. Otherwise plan a single issue.
5. **Investigate the repository** for the files the plan names: every file in Affected Scope must be confirmed to exist (or tagged `[new]`).
6. **Compose the full draft**: title, the complete body with every section filled in, labels, parent, blockers and status. For a Container, compose the parent draft and every sub-issue draft. For an issue that adds or changes a screen, ask whether to agree its mockup now or later; for now, agree it on the canvas and export it first (**Mockups**) and end the body with the Mockups section, and for later, describe the screen in text and list the mockup in Open Questions. An issue with anything the user postponed gets `In Refinement` and the Open Questions section; any other issue gets `Ready for Development`. A Container gets the status the Container rule gives it (**Repository and Project**).
7. **Present the draft for approval** as described in **Approval and Body Files**, using this format:

   ```
   ---
   DRAFT
   Title: <title>
   Labels: <Bug/Enhancement/Feature/Task>[, Container] | Status: <Ready for Development/In Refinement>
   Parent: #<number> (<title>) | none
   Blocked by: #<number> (<title>) | PR <N> of <M>, ... | none

   <full issue body>
   ---

   Approving this draft authorizes: <the GitHub writes, per issue>
   ```

   For a Container, show the parent draft first, then each sub-issue draft in order, and end with one `Approving this draft authorizes:` line for all of them.
8. **Wait for approval** under **Approval and Body Files** before running any GitHub write command.
9. Create the issue (see Commands), assigned to the login from `gh api user`. Always add it to the project and set the status the approved draft names (see Commands). If creation succeeded but a later step failed, resume from the existing issue rather than creating a duplicate.
10. For a Container: create each sub-issue in order using step 9, including assignment, project placement and the status its draft names for every child. Link each child to the Container, then verify the links.
11. Set every blocker the approved draft lists, for each created issue, after all issues of the request exist, then verify them (see Commands).
12. For every created issue with a Mockups section: push its PNGs to its folder in the `assets` branch, and its sources to the folder that keeps them, and edit its body to put its number into the links.
13. Report back with the issue numbers as Markdown links: `[#<number>](<url>)`.

### Updating an existing issue

1. Get the issue number from the user's message.
2. Fetch the current issue.
3. Work out what the user wants changed and which body sections are affected. Keep all content the user did not ask to change. If the change adds or alters a screen, ask whether to agree its mockup now or later; for now, agree it on the canvas first and update its sources and PNGs in the `assets` branch as **Mockups** describes, including the parent Container's folder and Mockups section; that Container edit is shown in the same draft; for later, list the mockup in Open Questions. If the change leaves something open, ask it, and list it in the Open Questions section only when the user postpones it. If the change makes the issue build on another one, or stop building on it, change its blockers in the draft (**Dependencies**).
4. Compose the full updated body. Never send a partial body; the edit replaces the whole description.
5. Show the full updated draft clearly marked as the version that will replace the current one, with its `Blocked by:` and `Approving this draft authorizes:` lines, and obtain approval under **Approval and Body Files**.
6. Edit the issue, changing only what the user explicitly asked for (title, body, labels). Then set and remove blockers until the issue's list matches the approved draft, and verify it (see Commands).
7. Read the status. If the issue is `In Refinement` and the edit removed its Open Questions section, move it to `Ready for Development`; if it is `Ready for Development` and the edit added that section, move it to `In Refinement`. Then apply the Container rule to its parent (**Repository and Project**). Never change any other status.
8. Report back with `[#<number>](<url>)` and a short summary of what changed.

### Refining an existing issue

Refining turns a raw idea into an implementation plan. It is the update path plus investigation, and it replaces the description instead of merging into it.

1. Fetch the issue. Read the existing description as a statement of intent; refine rewrites it in full.
2. **Investigate the repository before writing anything.** Find the modules, classes and files the idea touches, read the surrounding code, and check `CLAUDE.md` and `.claude/rules/` for the conventions the change must follow. A plan that names files nobody checked is worse than no plan.
3. **Verify what is uncertain instead of asserting it.** Where the right solution is not obvious, run the affected tests, run a script, or exercise the code path as described in the Commands section of `CLAUDE.md`. What a run proves goes into the plan; what a run disproves must not.
4. Judge the scope by meaning and by module (**Split by meaning**, **Backend and frontend apart**). If the plan holds more than one piece, propose the Container split and its sub-issues instead of writing an oversized plan.
5. Apply **Clarifications** to every decision that belongs to the user, including what the investigation could not resolve, combining the remaining questions into one `AskUserQuestion` call when needed. Include established blockers (**Dependencies**) in the draft without a separate confirmation question.
6. Compose the complete description in the standard structure, choosing the Implementation Steps format that fits the work. If the plan adds or changes a screen, ask whether to agree its mockup now or later; for now, agree it on the canvas and export it first, push the PNGs and sources to the issue's folder in the `assets` branch and end the description with the Mockups section (**Mockups**), and for later, list the mockup in Open Questions.
7. Present the full replacement draft with its `Blocked by:` and `Approving this draft authorizes:` lines and obtain approval under **Approval and Body Files**.
8. Edit the issue with the full body. Correct the type label in the same call if the investigation contradicts it. Then set and remove blockers until the issue's list matches the approved draft, and verify it (see Commands). Read the status; if it is `In Refinement` or `Ready for Development`, set `Ready for Development` when the refined description has no Open Questions section and `In Refinement` when it has one, then apply the Container rule to its parent (**Repository and Project**). Never change any other status.
9. Post a comment summarizing what was planned and what was verified: which components the plan touches, and which claims a run confirmed.
10. Report back with `[#<number>](<url>)`.
