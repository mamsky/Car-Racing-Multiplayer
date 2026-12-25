FROM node:24-bookworm-slim AS workspace
WORKDIR /app
RUN npm install -g pnpm@12.30.1
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/controller/package.json apps/controller/
COPY apps/game/package.json apps/game/
COPY apps/server/package.json apps/server/
COPY packages/config/package.json packages/config/
COPY packages/protocol/package.json packages/protocol/

FROM workspace AS build
RUN pnpm install --frozen-lockfile --ignore-scripts
COPY . .
RUN pnpm build

FROM workspace AS prod-deps
ENV PNPM_CONFIG_VIRTUAL_STORE_TYPE=project
RUN pnpm install --frozen-lockfile --ignore-scripts --prod

FROM node:24-bookworm-slim AS production
WORKDIR /app
ENV NODE_ENV=production

# Keep the virtual store and workspace symlink targets at their original paths.
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=prod-deps /app/apps/server/node_modules ./apps/server/node_modules
COPY --from=prod-deps /app/apps/game/node_modules ./apps/game/node_modules
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/packages ./packages
COPY --from=build /app/phase1/protocol.schema.json ./phase1/protocol.schema.json
COPY --from=build /app/apps/server/package.json ./apps/server/package.json
COPY --from=build /app/apps/server/src ./apps/server/src
COPY --from=build /app/apps/game/package.json ./apps/game/package.json
COPY --from=build /app/apps/game/src ./apps/game/src
COPY --from=build /app/apps/game/dist ./apps/game/dist
COPY --from=build /app/apps/controller/dist ./apps/controller/dist

USER node
EXPOSE 18443
CMD ["node", "apps/server/src/index.ts"]
