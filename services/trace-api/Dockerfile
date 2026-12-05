# SPDX-License-Identifier: Apache-2.0
# Copyright 2026 The Làng Nghề Số contributors
FROM node:22-alpine
RUN apk add --no-cache ttf-dejavu
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY *.js ./
COPY routes ./routes
COPY migrations ./migrations
USER node
EXPOSE 3000
CMD ["node", "server.js"]
