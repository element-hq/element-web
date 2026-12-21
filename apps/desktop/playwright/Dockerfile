# syntax=docker.io/docker/dockerfile:1.29-labs@sha256:36366b12c1dffb228bb25e9feffb73707b93388f084f4927d2b7686dba29e76a

# PNPM source
FROM ghcr.io/pnpm/pnpm:12.30.1@sha256:3124aecab7198bf53e203bad0cb9bb21e07840bffaad6482737bc7ec28c4a448 AS pnpm

FROM mcr.microsoft.com/playwright:v1.66.0-jammy@sha256:41b22a30d6840075a1293dca2774c05b79d3fa3449459b3797c655e1c72f8904

WORKDIR /work

COPY --from=pnpm /opt/pnpm /opt/pnpm
RUN ln -s /opt/pnpm/pnpm /usr/local/bin/pnpm

# libgl1-mesa-dri is a recommend of xvfb, listed explicitly so Electron keeps software GL under Xvfb
RUN apt-get update && \
    apt-get -y install --no-install-recommends xvfb dbus-x11 libgl1-mesa-dri && \
    apt-get purge -y --auto-remove && \
    rm -rf /var/lib/apt/lists/* && \
    npm install -g pnpm@latest-11

ENV GITHUB_ACTIONS=1
ENV DEBUG=pw:browser

# switch to node user
USER 1000:1000

COPY apps/desktop/playwright/docker-entrypoint.sh /opt/docker-entrypoint.sh
ENTRYPOINT ["bash", "/opt/docker-entrypoint.sh"]
