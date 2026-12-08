#!/usr/bin/env bash
# Inicia a demo local do Genck Ponto (Linux/macOS). Uso: ./demo/iniciar.sh
set -euo pipefail
cd "$(dirname "$0")"
command -v docker >/dev/null || { echo "Instale o Docker: https://docs.docker.com/get-docker/"; exit 1; }
docker info >/dev/null 2>&1 || { echo "O Docker não está em execução."; exit 1; }

senha() { LC_ALL=C tr -dc 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789' </dev/urandom | head -c 18; }
if [ ! -f .env.demo ]; then
  umask 077
  {
    echo "DEMO_SENHA_BANCO=$(senha)"
    echo "DEMO_JWT_SECRET=$(openssl rand -base64 48 | tr -d '\n')"
    echo "DEMO_CHAVE_DADOS=$(openssl rand -base64 32)"
    echo "DEMO_SENHA_USUARIOS=$(senha)"
  } > .env.demo
  echo "Senhas e chaves da demo geradas em demo/.env.demo"
fi

docker compose --env-file .env.demo up -d --build
echo "Aguardando o sistema ficar pronto..."
for _ in $(seq 1 90); do
  [ "$(curl -s -o /dev/null -w '%{http_code}' http://localhost:8080/api/auth/me || true)" = "401" ] && break
  sleep 2
done
echo
echo "Genck Ponto (demo) pronto em http://localhost:8080"
echo "Caixa de e-mail de teste:      http://localhost:8025"
echo "Administrador: admin@demo.genck | Colaborador: colaborador@demo.genck"
echo "Senha (as duas): $(grep DEMO_SENHA_USUARIOS .env.demo | cut -d= -f2)"
echo "Para parar: docker compose --env-file demo/.env.demo -f demo/docker-compose.yml down"
