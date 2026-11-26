#!/usr/bin/env bash
# Restaura um backup cifrado num banco VAZIO (nunca direto em produção sem conferir antes).
# Uso: AGE_IDENTITY=/caminho/chave-privada.txt ./restaurar.sh s3://bucket/arquivo.dump.age postgresql://.../banco_restaurado
set -euo pipefail

origem="${1:?informe o arquivo no S3}"
destino="${2:?informe a URL do banco de destino}"
: "${AGE_IDENTITY:?defina AGE_IDENTITY com o caminho da chave privada}"

aws s3 cp "$origem" - --only-show-errors \
  | age --decrypt --identity "$AGE_IDENTITY" \
  | pg_restore --no-owner --no-privileges --exit-on-error --dbname "$destino"

echo "Restauração concluída em ${destino}. Rode a verificação de integridade das marcações antes de usar."
