# Security

## Threat model

### Entry points

- The REST API in `backend/`, reached only through the `/api` proxy of the frontend.
- Sign-in and linking through OpenID Connect: `GET /user/auth/authorize/{provider}`, the provider callback `GET /user/auth/callback/{provider}`, `POST /user/auth/token`, `POST /user/auth/revoke`, `POST /user/auth/link/{provider}` with its `/complete`, and `POST /user/auth/merge`.
- The transaction import upload, an XLSX or CSV file read by `transaction_import_reader.py`.
- The responses of outside services: the sign-in providers' discovery documents, JWKS and ID tokens, and the exchange rates.
- The GitHub Actions workflows, which hold the deploy secrets.

### Trust boundaries

- Browser and backend: everything in a request is untrusted until the backend checks it. The user is the `sub` of a verified access token, never an id from the body, the path or the query.
- Backend and outside services: a provider's answer is trusted only after its ID token passes the JWKS, `iss`, `aud`, `exp` and `nonce` checks; exchange rates are data to validate.
- CI and production: secrets live only in the repository secrets and are rendered into the production settings at deploy time.

### Sensitive data

- Access tokens (JWTs signed with `jwt_secret`) and refresh tokens. The database keeps only the hash of a refresh token and of every one-time code (`utils.hash_secret`).
- Provider identities: provider, `sub`, username and verified email.
- Each user's financial records: accounts, transactions, locations and imports.
- Every value of the production settings.

### Privileged actions

- Merging another user into the signed-in one, which moves all of that user's data.
- Linking and unlinking a sign-in provider.
- Applying an import, which writes many transactions and creates accounts, categories and locations.
- The deploy, which runs the migrations.

### Areas that need attention in a review

- The scoping of every read and write of user data to the signed-in user (**Rules**, **Data of other users**).
- The refresh token rotates with reuse detection, and the request transaction commits the family revocation before it re-raises `RefreshTokenReusedException`. An access token stays valid until it expires even after its refresh token is revoked; its short lifetime is the accepted limit.
- `get_refresh_token` refuses a present `Origin` outside `allowed_origins`, next to `SameSite=Strict`. The one-time code goes only to a `redirect_uri` in `allowed_redirect_uris`, and its exchange checks the PKCE verifier.
- A link callback never attaches the identity itself: completion checks the one-time code against the Bearer user, so a forged link cannot attach an attacker's identity to the victim. A merge code is accepted only for the user it was issued to.
- The import reader bounds what a file can cost: `MAX_IMPORT_BYTES`, `MAX_IMPORT_ROWS` and `_MAX_XLSX_EXPANDED_BYTES` in `transaction_import_reader.py`, with the proxy's `client_max_body_size` in `frontend/nginx.conf` just above the first.
- The deploy refuses a secret that would break the rendered settings.

## Rules

Each rule is written here once, and other rule files link to it. A finding against a rule takes the grade the rule names (`.claude/review/pr-review.md` **Severity** says which grades block).

### Production infrastructure

- Nothing in the repository describes the real production infrastructure: no host address or name, network, port bound on the host, path on the server, database name or user, VPN or tunnel detail, or how the database is reached. Such values live only in the repository secrets and variables and on the server. The configuration may name the services it runs and the names of its secrets and variables, but never their values. The app's public URLs, which every visitor sees, are not covered. **P1**, the highest grade.

### Data of other users

- Every read and write of user data is scoped to the signed-in user's id, taken from the verified token. A query that leaves it out reads or changes another user's data. **P1**.

### Secrets and logs

- Never hardcode a credential, token or secret. Load it from the environment through the module's settings (`.claude/rules/python.md` **Configuration**, `.claude/rules/typescript.md` **Configuration**). **P1**.
- Never log sensitive data: passwords, tokens, one-time codes, session ids or personal data. **P1**.

### Input

- Validate every external input before processing it: request bodies, sign-in provider data, uploaded files and responses of third-party APIs. **P2**.
- A response of our own backend to the frontend is not parsed again: its contract is the types generated from the backend's schema. Data from anywhere else (the URL, storage, a third party) is parsed with Zod before use. **P2**.

### Tokens in the browser

- The access token is kept in memory only. The refresh token is an `HttpOnly`, `Secure`, `SameSite=Strict` cookie that the backend sets on its auth path, so script never reads it. Neither token is ever written to `localStorage`, `sessionStorage` or a cookie that script can read. **P1**: it opens the app to token theft.
- No `dangerouslySetInnerHTML`, and a URL from data goes into an `href` or `src` only after it is checked to be `http:` or `https:`. **P1**: it opens the app to script injection.
