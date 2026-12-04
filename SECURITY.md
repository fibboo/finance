# Security

The threat model of Finance and the security rules for code and reviews. Each rule is written here once; other rule files link to it. A finding against a rule is graded P1–P3 by `.claude/review/pr-review.md` **Severity**, unless the rule names its grade.

## Threat model

### Entry points

- The REST API in `backend/`, reached only through the `/api` proxy of the frontend (the Vite dev server locally, nginx in production behind a Cloudflare Tunnel). No service publishes a port on the public address.
- Sign-in and linking through OpenID Connect: `GET /user/auth/authorize/{provider}`, the provider callback `GET /user/auth/callback/{provider}`, `POST /user/auth/token`, `POST /user/auth/revoke`, `POST /user/auth/link/{provider}` with its `/complete`, and `POST /user/auth/merge`. The providers are Telegram and Google.
- The transaction import upload, an XLSX or CSV file read by `transaction_import_reader.py`.
- The responses of outside services: the providers' discovery documents, JWKS and ID tokens, and the rates of open.er-api.com.
- The GitHub Actions workflows, which hold the deploy secrets and reach the VPS over SSH.

### Trust boundaries

- Browser and backend: everything in a request is untrusted until the backend checks it. The user is the `sub` of a verified access token, never an id from the body, the path or the query.
- Backend and outside services: provider answers are trusted only after the ID token passes the JWKS, `iss`, `aud`, `exp` and `nonce` checks; exchange rates are data to validate, not code.
- CI and the VPS: secrets live only in the repository secrets and are rendered into `backend/.env-production` and the project `.env` at deploy time.

### Sensitive data

- Access tokens (HS256 JWTs signed with `jwt_secret`) and refresh tokens; the database keeps only the SHA-256 hash of a refresh token and of every one-time code.
- Provider identities (`external_users`: provider, `sub`, username, verified email).
- Each user's financial records: accounts, transactions, locations and imports.
- The production secrets: database password, JWT secret, provider client secrets, the Cloudflare tunnel token and the SSH key.

### Privileged actions

- Merging another user into the signed-in one, which moves all of that user's data.
- Linking and unlinking a sign-in provider.
- Applying an import, which writes many transactions and creates accounts, categories and locations.
- The deploy, which runs the migrations on the production database after a `pg_dump`.

### Areas that need attention in a review

- Every read and write of user data is scoped to the signed-in user's id. A query that leaves out `user_id` leaks or changes another user's data.
- The refresh token rotates with reuse detection, and the request transaction commits the family revocation before it re-raises `RefreshTokenReusedException`. An access token stays valid until it expires even after its refresh token is revoked; the short lifetime is the accepted limit.
- `get_refresh_token` refuses a present `Origin` outside `allowed_origins`, next to `SameSite=Strict`; the one-time code goes only to a `redirect_uri` in `allowed_redirect_uris`, and its exchange checks the PKCE verifier.
- A link callback never attaches the identity itself: completion checks the one-time code against the Bearer user, so a forged link cannot attach an attacker's identity to the victim. A merge code is accepted only for the user it was issued to.
- The import reader bounds what a file can cost: 5 MB per upload (nginx allows 6 MB), 10,000 non-empty rows and 64 MB of expanded XLSX content.
- The deploy refuses a secret with a single quote, since secrets are rendered into single-quoted values.

## Rules

### Secrets and logs

- Never hardcode a credential, token or secret. Load it from the environment through the module's settings (`.claude/rules/python.md` **Configuration**, `.claude/rules/typescript.md` **Configuration**).
- Never log sensitive data: passwords, tokens, one-time codes, session ids or personal data.

### Input

- Validate every external input before processing it: request bodies, sign-in provider data, uploaded files and responses of third-party APIs.
- A response of our own backend to the frontend is not parsed again: its contract is the types generated from the backend's schema. Data from anywhere else (the URL, storage, a third party) is parsed with Zod before use.

### Tokens in the browser

- The access token is kept in memory only. The refresh token is an `HttpOnly`, `Secure`, `SameSite=Strict` cookie that the backend sets on its auth path, so script never reads it. Neither token is ever written to `localStorage`, `sessionStorage` or a cookie that script can read. **P1**: it opens the app to token theft.
- No `dangerouslySetInnerHTML`, and a URL from data goes into an `href` or `src` only after it is checked to be `http:` or `https:`. **P1**: it opens the app to script injection.
