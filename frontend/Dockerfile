# SPDX-License-Identifier: Apache-2.0
# Copyright 2026 The Làng Nghề Số contributors

FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM node:22-alpine AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
ARG PUBLIC_API_PROXY_TARGET=http://apisix:9080
ARG KEYCLOAK_PROXY_TARGET=http://keycloak:8080
ARG NEXT_PUBLIC_KEYCLOAK_REALM=dxos
ARG NEXT_PUBLIC_KEYCLOAK_CLIENT_ID=dxos-web
ARG NEXT_PUBLIC_API_BASE_URL=
ARG NEXT_PUBLIC_KEYCLOAK_URL=
ARG NEXT_PUBLIC_IOT_BUCKET=dxos-iot
ENV PUBLIC_API_PROXY_TARGET=${PUBLIC_API_PROXY_TARGET}
ENV KEYCLOAK_PROXY_TARGET=${KEYCLOAK_PROXY_TARGET}
ENV NEXT_PUBLIC_KEYCLOAK_REALM=${NEXT_PUBLIC_KEYCLOAK_REALM}
ENV NEXT_PUBLIC_KEYCLOAK_CLIENT_ID=${NEXT_PUBLIC_KEYCLOAK_CLIENT_ID}
ENV NEXT_PUBLIC_API_BASE_URL=${NEXT_PUBLIC_API_BASE_URL}
ENV NEXT_PUBLIC_KEYCLOAK_URL=${NEXT_PUBLIC_KEYCLOAK_URL}
ENV NEXT_PUBLIC_IOT_BUCKET=${NEXT_PUBLIC_IOT_BUCKET}
RUN npm run build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV HOSTNAME=0.0.0.0
ENV PORT=3000

RUN addgroup -S nextjs && adduser -S nextjs -G nextjs
COPY --from=builder --chown=nextjs:nextjs /app/public ./public
COPY --from=builder --chown=nextjs:nextjs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nextjs /app/.next/static ./.next/static

USER nextjs
EXPOSE 3000
CMD ["node", "server.js"]
