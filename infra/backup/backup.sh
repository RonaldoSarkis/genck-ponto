#!/usr/bin/env bash
# Backup lógico cifrado do banco (complementa os backups automáticos do RDS).
# O arquivo é cifrado com a chave PÚBLICA do destinatário (age): quem tem acesso ao bucket
# não consegue ler o conteúdo sem a chave privada, que fica guardada fora da AWS.
#
# Variáveis: DATABASE_URL (usuário genck_leitura), AGE_RECIPIENT (chave pública age1...),
#            BACKUP_BUCKET (s3://... com versionamento e Object Lock ativados)
set -euo pipefail

: "${DATABASE_URL:?defina DATABASE_URL}"
: "${AGE_RECIPIENT:?defina AGE_RECIPIENT}"
: "${BACKUP_BUCKET:?defina BACKUP_BUCKET}"

carimbo=$(date -u +%Y%m%dT%H%M%SZ)
arquivo="genck-ponto-${carimbo}.dump.age"

# O dump vai direto para a cifragem: nenhum arquivo em texto aberto toca o disco.
pg_dump --format=custom --no-owner --no-privileges "$DATABASE_URL" \
  | age --encrypt --recipient "$AGE_RECIPIENT" \
  | aws s3 cp - "${BACKUP_BUCKET}/${arquivo}" --sse aws:kms --only-show-errors

echo "Backup enviado: ${BACKUP_BUCKET}/${arquivo}"
