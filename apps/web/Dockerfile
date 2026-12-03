# Painel web do Genck Ponto servido por nginx (imagem de demonstração)
FROM node:22-bookworm-slim AS build
RUN corepack enable
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile --filter @genck/web...
COPY apps/web apps/web
RUN pnpm --filter @genck/web exec vite build

FROM nginx:1.27-alpine
COPY demo/nginx.conf /etc/nginx/conf.d/default.conf
COPY demo/nginx-seguranca.conf /etc/nginx/seguranca.conf
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
EXPOSE 8080
