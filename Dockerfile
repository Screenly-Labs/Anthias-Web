# syntax=docker/dockerfile:1
# check=skip=SecretsUsedInArgOrEnv

# Anthias Web as a static site behind nginx. See "Run with Docker" in
# README.md. Base images are pinned by digest; Dependabot bumps them.

# The build output is plain static files, identical on every
# architecture, so this stage runs on the build host's own platform and
# the arm64 image never needs emulation.
FROM --platform=$BUILDPLATFORM cgr.dev/chainguard/node:latest-dev@sha256:c29ceec5977bc1a11e164ce1799c7295d77055591b136c77ae22eacb840d8825 AS build

# Chainguard's bun image is not on the free tier, so bun comes from npm
# on top of the node image, at a pinned version. Its postinstall fetches
# the native binary, so npm has to be allowed to run it.
ARG BUN_VERSION=1.4.5

USER root
RUN npm install --global --no-fund --no-audit --allow-scripts=bun bun@${BUN_VERSION}

WORKDIR /app
COPY package.json bun.lock bunfig.toml ./
RUN bun install --frozen-lockfile

COPY . .

# Served from the root of its own origin, not a GitHub Pages subpath.
ARG VITE_BASE=/
# The production values. The analytics "secret" is a public Measurement
# Protocol key, already in src/platform/analytics.ts, which is why the
# secrets-in-ARG lint is skipped at the top of this file. Pass an empty string to turn one off, e.g.
# --build-arg VITE_SENTRY_DSN= for no error reporting.
ARG VITE_SENTRY_DSN=https://4c2e171ff25a302a749a369cd54f28cc@o4512299107287040.ingest.us.sentry.io/4512522722476032
ARG VITE_ANALYTICS_MEASURE_ID=G-S3VX8HTPK7
ARG VITE_ANALYTICS_API_SECRET=G8NcBpRIS9qBsOj3ODK8gw
ARG VITE_ANALYTICS_OPT_OUT
ARG VITE_RELAY_URL=https://relay.anthias.io
# There is no .git in the build context, so CI names the build itself.
# Left unset, they fall back to package.json's version and "unknown".
ARG VITE_APP_VERSION
ARG VITE_GIT_BRANCH
ARG VITE_GIT_COMMIT

RUN bun run build \
 && bun docker/nginx-conf.ts > nginx.conf

FROM cgr.dev/chainguard/nginx:latest@sha256:d239032a6d1b60f24b60dc3366fcd4130e27b1a8f6c0c112c234b88db09755b9

COPY --from=build /app/nginx.conf /etc/nginx/conf.d/nginx.default.conf
COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 8080
