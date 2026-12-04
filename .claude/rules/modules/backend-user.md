---
paths:
  - "backend/**/user/**"
  - "backend/**/api/*deps*"
  - "backend/**/api/*cookies*"
  - "backend/app/main.py"
  - "backend/app/exceptions/**"
---

# backend: users and sign-in

## Tokens

`get_user_id` checks the access token's signature and expiry without reading the database, so an access token stays valid until it expires even after its refresh token is revoked.

Refresh tokens rotate, and presenting a revoked one means it was copied, so the whole family is revoked. That revocation must outlive the 401 it answers with, while `DbTransaction` rolls a request back on any exception, so `_get_db_transaction` commits before re-raising `RefreshTokenReusedException`, and only that one.

The backend serves web clients only, so the refresh token never appears in a response body: it is an `HttpOnly; Secure; SameSite=Strict` cookie on the auth path, defined once in `app/api/cookies.py`. The frontend proxy rewrites its path, and the backend knows nothing of that. `Secure` stays on everywhere: Chromium and Firefox accept it on `http://localhost` while Safari may drop it, so local development uses Chrome or Firefox. `get_refresh_token` refuses a present `Origin` outside `allowed_origins` as a CSRF defence next to `SameSite=Strict`. `/revoke` without the cookie succeeds, since RFC 7009 has a revocation always succeed. The authorization code grant revokes the family of a cookie it is sent before it issues a new one, so a second sign-in in the same browser leaves no live token behind.

## Sign-in

The backend is the OpenID Connect client towards the providers and the authorization server towards our own clients. The one-time code goes only to a `redirect_uri` in `allowed_redirect_uris`. The redirecting handlers declare `response_class=RedirectResponse` and return the URL, so no handler builds a response and OpenAPI documents a redirect.

An unknown `state` answers 401, because there is no trusted client to redirect to. A request that is expired or already completed redirects with `expired_request` and writes nothing. Every other callback failure redirects to the client with an error and marks the request used, so its `state` cannot be completed later, except the race on the unique constraints: it rolls the request transaction back, the used mark included, so the request stays unused until it expires. A provider's `error` that is not a valid RFC 6749 error is replaced before it goes into the redirect. An unknown, used or expired code answers alike, since RFC 6749 names all of them `invalid_grant`.

A new user's fallback username is random, so it never shows the provider's id and cannot be taken in advance for a given identity. Users are matched by provider and `sub`, never by email, because Telegram returns none; an email is kept only when `email_verified` is true, so an unverified address is never stored as the user's; Telegram's `sub` is not the Telegram user id. Google issues tokens with `accounts.google.com` as well as `https://accounts.google.com`, hence `issuer_aliases`. Each call builds a fresh Authlib client, so the discovery document and the JWKS are not cached in the process.

Locally both providers are issuers of the `mock-oidc` compose service, reached as `mock-oidc.localhost:8080` by the browser and the backend alike: browsers resolve `*.localhost` to the local machine, and inside compose the name is a network alias, so the `iss` its tokens carry matches for both.

## Linking

The link start answers the provider URL as JSON, because a browser redirect cannot carry the Bearer header. Its callback never attaches the identity itself, since the browser that reaches it is not proven to be the signed-in client: a forged link could otherwise attach an attacker's identity to the victim. The client completes the link with the one-time code, its PKCE verifier and its Bearer token, and completion reads the identity's owner itself, because time passes between callback and completion. An identity of another user is never moved by a link: completion offers a merge instead. A link code is never accepted by the token endpoint, since it proves a link, not a sign-in. The unique constraints on `external_users` close the remaining races. Unlinking locks the user's identities first, so two concurrent calls cannot remove the last one.

## Account merge

Both users are locked `FOR UPDATE` in id order, which also holds back every insert that references either of them, such as a refresh token of the other user's session, so nothing new points at the user the merge deletes. The other locks of the user row take `FOR NO KEY UPDATE`: an import run holds the classification lock for minutes, and the token refresh's insert, whose foreign key needs `KEY SHARE`, must not wait for it. Then the money accounts are locked, so two overlapping merges lock in the same order and cannot deadlock. A merge is refused when both users have a base currency and they differ, while a current user without one takes the other's, and for an identity of one provider on both users, since dropping one would lose a way to sign in. Same-named categories, income sources, EQUITY accounts and locations fold into the current user's, which moves no money between money accounts; a money account whose name is taken gets a numeric suffix. The foreign keys to a user have no `ON DELETE`, so the merge deletes the other user's refresh tokens and requests itself.

## Base currency

A user is created without a base currency, so signing in needs nothing but the provider's answer. It is chosen once, because every stored base amount is in it, and choosing it creates the default accounts; the update matches only a row whose currency is still null, so two concurrent calls cannot both create them. A user has no accounts until then, so the defaults cannot collide with an existing name.

## Username

Usernames are unique regardless of case. The input rule covers new input only, so a provider username kept at registration may stay as it came. The pattern also lists `A-Z`, because Pydantic checks the pattern before it lowercases.
