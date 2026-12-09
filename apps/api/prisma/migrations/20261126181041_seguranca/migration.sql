-- AlterTable
ALTER TABLE "usuarios" ADD COLUMN     "bloqueado_ate" TIMESTAMP(3),
ADD COLUMN     "mfa_ativo" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "mfa_codigos_recuperacao" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "mfa_segredo_cifrado" TEXT,
ADD COLUMN     "mfa_ultimo_passo" INTEGER,
ADD COLUMN     "tentativas_falhas" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "ultimo_login_em" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "sessoes" (
    "id" TEXT NOT NULL,
    "usuario_id" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "mfa_verificado" BOOLEAN NOT NULL DEFAULT false,
    "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expira_em" TIMESTAMP(3) NOT NULL,
    "revogada_em" TIMESTAMP(3),
    "ip" TEXT,
    "user_agent" TEXT,

    CONSTRAINT "sessoes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "eventos_seguranca" (
    "id" TEXT NOT NULL,
    "cliente_id" TEXT,
    "usuario_id" TEXT,
    "tipo" TEXT NOT NULL,
    "ip" TEXT,
    "user_agent" TEXT,
    "detalhes" JSONB,
    "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "eventos_seguranca_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "sessoes_token_hash_key" ON "sessoes"("token_hash");

-- CreateIndex
CREATE INDEX "sessoes_usuario_id_idx" ON "sessoes"("usuario_id");

-- CreateIndex
CREATE INDEX "eventos_seguranca_tipo_criado_em_idx" ON "eventos_seguranca"("tipo", "criado_em");

-- CreateIndex
CREATE INDEX "eventos_seguranca_ip_criado_em_idx" ON "eventos_seguranca"("ip", "criado_em");

-- CreateIndex
CREATE INDEX "eventos_seguranca_cliente_id_criado_em_idx" ON "eventos_seguranca"("cliente_id", "criado_em");

-- AddForeignKey
ALTER TABLE "sessoes" ADD CONSTRAINT "sessoes_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuarios"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Auditoria e eventos de segurança são somente inclusão (append-only).
CREATE OR REPLACE FUNCTION bloquear_alteracao_registro() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Registros de auditoria e segurança não podem ser alterados nem excluídos.';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER auditoria_somente_inclusao
  BEFORE UPDATE OR DELETE ON "auditoria"
  FOR EACH ROW EXECUTE FUNCTION bloquear_alteracao_registro();

CREATE TRIGGER eventos_seguranca_somente_inclusao
  BEFORE UPDATE OR DELETE ON "eventos_seguranca"
  FOR EACH ROW EXECUTE FUNCTION bloquear_alteracao_registro();
