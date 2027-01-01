# syntax=docker/dockerfile:1

FROM node:24-bookworm-slim

WORKDIR /app
COPY package.json package-lock.json .npmrc ./

# The locked better-sqlite3 ships Linux binaries. Avoid npm's implicit
# node-gyp rebuild and keep the compiler toolchain out of the image.
RUN --mount=type=cache,target=/root/.npm npm ci --ignore-scripts --no-fund --no-audit

COPY tsconfig.json vite.config.ts ./
COPY src ./src
COPY static ./static
RUN npm run prepare && npm run build

ENV NODE_ENV=production
EXPOSE 4173

CMD ["node", "node_modules/vite/bin/vite.js", "preview", "--host", "0.0.0.0", "--port", "4173", "--strictPort"]
