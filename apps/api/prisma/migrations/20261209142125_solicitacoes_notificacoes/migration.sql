-- CreateEnum
CREATE TYPE "TipoSolicitacao" AS ENUM ('INCLUSAO_MARCACAO', 'ABONO', 'FERIAS');

-- CreateEnum
CREATE TYPE "StatusSolicitacao" AS ENUM ('PENDENTE', 'APROVADA', 'RECUSADA', 'CANCELADA');

-- CreateTable
CREATE TABLE "solicitacoes" (
    "id" TEXT NOT NULL,
    "colaborador_id" TEXT NOT NULL,
    "solicitante_id" TEXT NOT NULL,
    "tipo" "TipoSolicitacao" NOT NULL,
    "status" "StatusSolicitacao" NOT NULL DEFAULT 'PENDENTE',
    "data_hora" TIMESTAMP(3),
    "data_inicio" DATE,
    "data_fim" DATE,
    "hora_inicio" TEXT,
    "hora_fim" TEXT,
    "justificativa_id" TEXT,
    "motivo" TEXT NOT NULL,
    "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "respondido_em" TIMESTAMP(3),
    "respondido_por_id" TEXT,
    "resposta" TEXT,
    "resultado_id" TEXT,

    CONSTRAINT "solicitacoes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notificacoes" (
    "id" TEXT NOT NULL,
    "usuario_id" TEXT NOT NULL,
    "titulo" TEXT NOT NULL,
    "texto" TEXT NOT NULL,
    "link" TEXT,
    "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lida_em" TIMESTAMP(3),

    CONSTRAINT "notificacoes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "solicitacoes_colaborador_id_criado_em_idx" ON "solicitacoes"("colaborador_id", "criado_em");

-- CreateIndex
CREATE INDEX "solicitacoes_status_criado_em_idx" ON "solicitacoes"("status", "criado_em");

-- CreateIndex
CREATE INDEX "notificacoes_usuario_id_criado_em_idx" ON "notificacoes"("usuario_id", "criado_em");

-- AddForeignKey
ALTER TABLE "solicitacoes" ADD CONSTRAINT "solicitacoes_colaborador_id_fkey" FOREIGN KEY ("colaborador_id") REFERENCES "colaboradores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "solicitacoes" ADD CONSTRAINT "solicitacoes_solicitante_id_fkey" FOREIGN KEY ("solicitante_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "solicitacoes" ADD CONSTRAINT "solicitacoes_respondido_por_id_fkey" FOREIGN KEY ("respondido_por_id") REFERENCES "usuarios"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "solicitacoes" ADD CONSTRAINT "solicitacoes_justificativa_id_fkey" FOREIGN KEY ("justificativa_id") REFERENCES "justificativas"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notificacoes" ADD CONSTRAINT "notificacoes_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuarios"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "solicitacoes" ADD CONSTRAINT "solicitacoes_motivo" CHECK (length("motivo") BETWEEN 5 AND 300);
ALTER TABLE "solicitacoes" ADD CONSTRAINT "solicitacoes_resposta_coerente" CHECK (("status" IN ('APROVADA', 'RECUSADA', 'CANCELADA')) = ("respondido_em" IS NOT NULL));

-- Solicitações não são apagadas. Só o status muda, uma única vez, de PENDENTE para o final.
CREATE OR REPLACE FUNCTION proteger_solicitacao() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Solicitações não podem ser excluídas.';
  END IF;
  IF OLD.status <> 'PENDENTE'
     OR NEW.status = 'PENDENTE'
     OR (NEW.colaborador_id, NEW.solicitante_id, NEW.tipo, NEW.data_hora, NEW.data_inicio, NEW.data_fim, NEW.hora_inicio, NEW.hora_fim, NEW.justificativa_id, NEW.motivo, NEW.criado_em)
        IS DISTINCT FROM
        (OLD.colaborador_id, OLD.solicitante_id, OLD.tipo, OLD.data_hora, OLD.data_inicio, OLD.data_fim, OLD.hora_inicio, OLD.hora_fim, OLD.justificativa_id, OLD.motivo, OLD.criado_em) THEN
    RAISE EXCEPTION 'Solicitações só podem ser respondidas ou canceladas uma vez.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER solicitacoes_protegidas
  BEFORE UPDATE OR DELETE ON "solicitacoes"
  FOR EACH ROW EXECUTE FUNCTION proteger_solicitacao();
