FROM node:24-bookworm-slim AS build
WORKDIR /source
RUN corepack enable
COPY . .
RUN YARN_ENABLE_IMMUTABLE_INSTALLS=true corepack yarn workspaces focus menta-server
RUN corepack yarn workspace menta-server build

FROM node:24-bookworm-slim
ENV NODE_ENV=production MENTA_HOST=0.0.0.0 MENTA_PORT=4317 MENTA_DB=/data/menta.sqlite
WORKDIR /app
COPY --from=build --chown=node:node /source/menta-server/src ./src
COPY --from=build --chown=node:node /source/menta-server/dist ./dist
COPY --from=build --chown=node:node /source/menta-server/package.json ./package.json
RUN mkdir /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 4317
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:4317/healthz').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"
CMD ["node", "--experimental-strip-types", "src/main.ts"]
