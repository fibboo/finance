# CLAUDE.md

## Rules

- **Keep CLAUDE.md a map.** It says what lives where: the modules, the folders and their roles, the commands and the conventions. Update it in a PR that adds, moves or removes a folder, a module, a command or a convention, and report any mismatch with the codebase you notice, even when it is unrelated to the current task, and fix it once the user agrees. A PR that only changes behaviour inside existing files does not touch it: what a screen shows, what an endpoint answers and how a function decides are stated by the code and its tests. This file is always loaded, so it stays short.
- **Module notes hold only what the code cannot say.** `.claude/rules/modules/` holds each module's notes, in files whose `paths:` frontmatter loads each one only while the files it describes are read. A note says why the code is as it is, or what breaks when someone changes it the obvious way: an invariant, a reason for not doing the obvious thing, a trap. It never states an endpoint's contract, an error code, a field list, what a screen shows or which file calls which; the code and its tests state those. A PR that changes behaviour touches a note only when the note became wrong.
- **Do not decide for the user.** When you have a suggestion for an improvement, a doubt, a contradiction you see or a mistake you notice, explain your view and ask the user what to do instead of acting on your own choice. Applying a repository rule that gives one answer is not such a decision; a rule that allows more than one answer, or doubt about which rule applies, is.
- **Write implementation plans in prose.** The full issue draft shown for approval includes the contract examples required by [issue-writer](.claude/skills/issue-writer/SKILL.md#issue-description-guidelines), including when the draft is presented in Plan mode.
- **Show skill output verbatim.** When a Skill tool returns a result, show it as returned. Report code review findings in the format of **Code Review** in `.claude/review/pr-review.md`.
- **Follow `SECURITY.md`**, the threat model and the security rules, imported here: @SECURITY.md
- **Read the rules of planned paths.** Claude Code loads a rule with `paths:` when it reads or edits a matching file. A rule that matches a path seen only in a plan, an issue draft or a diff is read in full before planning, drafting or reviewing that path.
- **Read the stage's file before acting.** `.claude/review/` holds the review criteria and `.claude/workflow/` the stages of work; neither loads at launch:
  - `.claude/review/pr-review.md`: before any review, `/code-review` included, and before deciding whether a finding blocks completion.
  - `.claude/workflow/issue-development.md`: before work on an issue starts (the steps, the checks before every commit, Git conventions, worktrees, refused access).
  - `.claude/workflow/cloud-session.md`: in a cloud session, before the backend tests or the local stack run.
  - `.claude/workflow/browser-check.md`: before the browser check and before mockups are rendered.

## Skill Triggers

- `#issue <description>`: create a new GitHub issue (invokes the `issue-writer` skill)
- `#issue <number>`: update an existing GitHub issue (invokes the `issue-writer` skill)

Skills live in `.claude/skills/<name>/SKILL.md`.

## Project Overview

Finance is a personal finance service: ledger accounts (money accounts, categories as EXPENSE accounts and income sources as INCOME accounts), locations, and income, expense, transfer and balance adjustment transactions. Users sign in through Telegram or Google. A FastAPI backend lives in `backend/` and a React frontend in `frontend/`.

Tech stack: Python, FastAPI, SQLAlchemy (async, asyncpg), Pydantic, pydantic-settings, PostgreSQL, Alembic, Docker, pytest with pytest-postgresql and pytest-xdist.

## Architecture

### Modules

A **module** is a directory that ships as its own container. It owns a `Dockerfile`, a `requirements/` folder or `package.json`, its tests, and a service entry in `docker-compose.yml`. The scoping rules for tests and the split of backend and frontend pull requests both depend on this boundary. Adding a module follows the `add-module` skill (`.claude/skills/add-module/SKILL.md`).

- **backend/**: the FastAPI API. Code is in `backend/app/`, tests in `backend/tests/`, migrations in `backend/db_migration/` (configured by `backend/alembic.ini`). Its compose service is `backend`, served on port 8000. Details, each loaded by path: `.claude/rules/modules/backend.md` (primary keys, the request transaction), `backend-user.md` (tokens, sign-in, linking, account merge, base currency, username), `backend-accounts.md` (currencies, ledger accounts, deleted accounts and locations), `backend-ledger.md` (transactions, postings, valuation, recalculation, balance adjustments, the summary), `backend-migrations.md` and `backend-imports.md`
- **frontend/**: the single-page app. Its compose service is `frontend`, the Vite dev server on port 5173, which proxies `/api` to `backend`; in production nginx (`frontend/nginx.conf`) serves the bundle on port 80 and proxies `/api` the same way. Stack: Vite, React with the React Compiler, TypeScript, React Router (data mode), TanStack Query, React Hook Form with Zod, openapi-fetch over types generated by openapi-typescript, CSS Modules, Vitest in jsdom with Testing Library and MSW, ESLint and Prettier. Code is in `frontend/src/`, with tests colocated as `*.test.tsx`. Conventions: `.claude/rules/typescript.md` and `.claude/rules/react.md`. Details: `.claude/rules/modules/frontend.md`
  - `app/`: the router (`router.tsx`), the route modules (`routes/`), the providers, the query client, the app layout with its navigation, the onboarding guard, and everything that composes more than one feature.
  - `features/<feature>/`: one domain each, in `api/`, `components/`, `hooks/` and `schemas/`: `auth` (the session, sign-in, linking a provider), `user`, `dictionaries`, `currencies`, `summary`, `accounts`, `transactions`, `locations` and `transaction-imports`.
  - `components/`: shared UI without domain knowledge, including the catalog list that Categories, Income sources and Locations share.
  - `hooks/`: hooks that features share.
  - `lib/`: the generated API types (`api-schema.ts`), the one openapi-fetch client (`api-client.ts`) with its `ApiError`, and the formatting and input rules of values such as money, dates and amounts.
  - `config/env.ts`: the one reader of `import.meta.env`.
  - `styles/`: `tokens.css`, `global.css` and `media.css`.
  - `test/`: the Vitest setup and the shared `render`.

### Backend layout

Packages under `backend/app/` are split by layer, and each layer is split by domain (`accounting`, `user`):

- `api/`: routers in `api/endpoints/<domain>/`, joined in `api/api.py`. `api/deps.py` holds the dependencies (the sessions, `DbTransaction`, the signed-in user, the refresh-token cookie) and `api/cookies.py` the HTTP-only steps of the token endpoints.
- `services/`: business logic as module-level functions (`<entity>_service.py`). `services/accounting/transaction_processor/` processes transactions: `base.py` is the abstract processor, one subclass per transaction type builds its postings, and `factory.py` picks the processor; the base never imports its subclasses, which keeps the package free of import cycles. `ledger_service.py` values the postings, `exchange_rate_service.py` gives market rates, and the `transaction_import_*` modules build the templates and read, check and apply imports. Sign-in is in `services/user/auth/`, tokens in `services/user/token_service.py` and the account merge in `services/user/merge_service.py`.
- `crud/`: data access. `crud/base.py` defines `CRUDBase`, which writes with `flush` and leaves the commit to the request transaction. Each entity has a crud module with a module-level instance.
- `models/`: SQLAlchemy models on `models/base.py`.
- `schemas/`: Pydantic schemas, plus `error_response.py` (`ErrorResponse`, `ErrorCodeType`).
- `exceptions/`: the `AppBaseException` hierarchy (`exceptions/base.py`), one file per HTTP status, turned into an `ErrorResponse` by the handler in `app/main.py`, except `ClientRedirect`, whose own handler redirects to the sign-in client.
- `configs/`: `settings.py` holds the settings instances, and `logging_settings.py` holds `get_logger` and `LogLevelType`.
- `db/postgres.py`: the async engine and `session_maker`.
- `utils/`: small pure helpers.

## Commands

Everything runs in Docker through `docker-compose.yml`, which has the `postgres`, `mock-oidc`, `backend` and `frontend` services. `mock-oidc` is a mock OpenID Connect server that stands in for Telegram and Google locally. Rebuild the image only when `backend/tests/Dockerfile` or `backend/requirements/` change. The `backend` service builds from `backend/`, mounts it as `/app` and reads its settings from the committed `backend/.env` through `env_file`. The `frontend` service runs the `node` image with `frontend/` mounted over its own `node_modules` volume, and installs with `npm ci` on start. Production and its deploy: `.claude/rules/ci.md`.

`scripts/connect-phone.ps1` connects an Android phone to the local app over wireless debugging and forwards its ports with `adb reverse`; `scripts/mdns-discovery.psm1` supplies its independent mDNS discovery (README, Testing on a phone).

### Format

Try the local CLI first, and fall back to Docker if the command is missing. Run from `backend/`, with paths relative to it, since `backend/pyproject.toml` holds the configuration and the container mounts `backend/` as `/app`:

```bash
black <changed_files>      || docker compose run --rm backend black <changed_files>
isort <changed_files>      || docker compose run --rm backend isort <changed_files>
```

The frontend formats with Prettier and lints with ESLint, both configured in `frontend/`. Run from `frontend/` after `npm ci`:

```bash
npx prettier --write <changed_files>
npm run lint
npm run typecheck
```

### Tests

Tests run through `backend/tests/Dockerfile`, and `backend/pytest.ini` sets the environment with fake values. The pytest-postgresql database is the one real service a suite starts. Every other external service stays mocked.

`backend/tests/db_migration/test_migrations.py` applies the Alembic revisions to an empty pytest-postgresql database, fails on any difference from the models, and runs the downgrade, so a model change needs a matching revision.

**Scoping rules: always apply both levels.**
1. **Module level**: only run tests for modules whose source files changed.
2. **File level**: within that module, pass only the test paths that correspond to the changed source files. Do not run the full suite when a subset is enough. If no test maps to the changed files (for example, only config or rule files changed), skip tests entirely.

```bash
docker build -t finance-test -f backend/tests/Dockerfile backend
docker run --rm -v "${PWD}/backend:/app" finance-test pytest -v -n auto <test_paths>
```

`<test_paths>` are relative to `backend/`, which is mounted as `/app` (`tests/services/...`, not `backend/tests/services/...`). A cloud session cannot build this image and pulls the one CI publishes when its Dockerfile and requirements match (`.claude/workflow/cloud-session.md`).

**Windows only:** run this in **PowerShell or WSL**, not Git Bash. Git Bash turns the current directory into a POSIX path (`/c/Users/...`) that Docker Desktop rejects. The volume then silently fails to mount, and the tests run against the files baked into the image.

The frontend runs Vitest in jsdom on the values `test.env` in `frontend/vite.config.ts` sets. From `frontend/`, pass only the colocated test files of the changed source files:

```bash
npm run test -- <test_paths>
```

### API types

`frontend/src/lib/api-schema.ts` is generated from the running backend's `/openapi.json` and committed. Regenerate it after any change to the API, with the backend up on port 8000 (`docker compose up -d backend`), from `frontend/`:

```bash
npm run generate:api
```

### Database migrations

```bash
docker compose exec backend alembic upgrade head
docker compose exec backend alembic revision --autogenerate -m "<description>"
```

### Test data

`backend/scripts/seed.py` fills a migrated local database through the services with a user, a dataset and the scenarios it asks for (README, Seeding test data):

```bash
docker compose exec backend python -m scripts.seed
```

## Git Conventions

`.claude/workflow/issue-development.md` **Git Conventions** has the branch, commit and PR formats and the project status transitions.

## CI/CD

`.github/workflows/tests.yml` runs the backend tests, the frontend checks and the API schema check on every pull request, each only when its files changed, and all of them on a push to `main`. `.github/workflows/deploy.yml` deploys `main` to production once the tests pass. Details: `.claude/rules/ci.md`.

## Issue Tracking

Issues live in GitHub Issues of `fibboo/finance` and on the GitHub project `fibboo-finace` (owner `fibboo`, number 3). The `issue-writer` skill creates and updates them through `gh api` and moves their statuses through the `github-projects` MCP server, which `.mcp.json` declares and `.claude/settings.json` enables (its token: README, Agent setup).
