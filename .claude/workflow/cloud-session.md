# Cloud session

Read this file in a cloud session before running the backend tests or the local stack.

A cloud session cannot build `backend/tests/Dockerfile`: its proxy refuses plain HTTP and the Debian and PostgreSQL package hosts are not reachable. It runs the backend tests and the local stack from the image that CI publishes on every push to `main`, which needs the environment's GHCR access (README, Agent setup).

1. Start `dockerd` in the background from the session's shell, whose proxy settings the daemon pulls through, and wait until `docker info` answers.
2. Run `git fetch --unshallow origin` while the clone is shallow (`git rev-parse --is-shallow-repository`), since a shallow history gives the wrong commit below. Take `<sha>` as `git log -1 --format=%H origin/main -- backend/tests/Dockerfile backend/requirements/`, the commit the published image is tagged with. When `git diff --quiet <sha> -- backend/tests/Dockerfile backend/requirements/` finds no difference, pull `ghcr.io/fibboo/finance-test:<sha>`, tag it `finance-test` for the test commands of `CLAUDE.md`, and tag it with the `backend` image name that `docker compose config --images` prints for the stack.
3. When it finds a difference and the branch does not change those paths itself, the branch is based on an older `main`: ask the developer whether to rebase it on `origin/main`. When the branch changes them, or the tag does not exist yet, the session has no image: say so, leave the backend tests to the pull request's `tests` job, and report that the browser check cannot run.
4. For the browser check, run `docker compose up -d --no-build postgres mock-oidc backend`. The backend does not start on an empty database, so run `docker compose run --rm --no-deps -T backend alembic upgrade head`, restart `backend` and wait until `GET /health` on port 8000 answers 200. The `frontend` container's `npm ci` fails on the proxy's certificate unless it trusts the session CA, so write this override outside the checkout and run `docker compose -f docker-compose.yml -f <override> up -d --no-build frontend`, then wait until port 5173 answers (its `npm ci` takes about a minute) before seeding:

   ```yaml
   services:
     frontend:
       volumes:
         - /root/.ccr/ca-bundle.crt:/etc/ssl/certs/ccr-proxy.crt:ro
       environment:
         - NODE_EXTRA_CA_CERTS=/etc/ssl/certs/ccr-proxy.crt
   ```
