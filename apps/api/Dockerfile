# API do Genck Ponto (imagem de demonstração)
# Imagem completa do Debian: já traz a OpenSSL de que o Prisma precisa, sem instalar pacotes extras.
FROM node:22-bookworm AS base
RUN corepack enable
WORKDIR /app

FROM base AS build
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile --filter @genck/api...
COPY apps/api apps/api
RUN pnpm --filter @genck/api exec prisma generate && pnpm --filter @genck/api build

FROM base AS final
ENV NODE_ENV=development
COPY --from=build /app /app
WORKDIR /app/apps/api
# Roda sem privilégios de root
RUN chown -R node:node /app
USER node
EXPOSE 3000
CMD ["sh", "-c", "./node_modules/.bin/prisma migrate deploy && ./node_modules/.bin/tsx prisma/seed-demo.ts && node dist/main.js"]
