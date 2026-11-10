FROM node:24.14.0-bookworm-slim AS build
WORKDIR /opt/menta
RUN corepack enable
COPY . .
RUN corepack yarn workspaces focus menta-web
RUN corepack yarn workspace menta-plugin-exploration build && corepack yarn workspace menta-web build
# Make the product package resolvable from the image-owned runtime profile.
RUN node menta-web/scripts/prepare-runtime-bundle.mjs

FROM node:24.14.0-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates git python3 curl ripgrep bash util-linux e2fsprogs && rm -rf /var/lib/apt/lists/*
WORKDIR /opt/menta
ENV PATH=/opt/menta/menta-web/node_modules/.bin:$PATH
COPY --from=build /opt/menta/node_modules ./node_modules
COPY --from=build /opt/menta/menta-web ./menta-web
COPY --from=build /opt/menta/menta-plugin-exploration ./menta-plugin-exploration
COPY --from=build /opt/menta/runtime-bundles ./runtime-bundles
COPY --from=build /opt/menta/vendor/menta ./vendor/menta
RUN mkdir -p /home/node/workspace /home/node/.dsh && chown -R node:node /home/node
USER node
CMD ["node", "--experimental-strip-types", "menta-web/src/runtime.ts"]
