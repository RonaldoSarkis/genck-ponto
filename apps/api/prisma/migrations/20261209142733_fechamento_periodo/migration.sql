-- CreateEnum
CREATE TYPE "StatusEspelho" AS ENUM ('PENDENTE', 'ASSINADO', 'CONTESTADO');

-- CreateTable
CREATE TABLE "fechamentos_periodo" (
    "id" TEXT NOT NULL,
    "empresa_id" TEXT NOT NULL,
    "inicio" DATE NOT NULL,
    "fim" DATE NOT NULL,
    "fechado_por_id" TEXT NOT NULL,
    "fechado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reaberto_em" TIMESTAMP(3),
    "reaberto_por_id" TEXT,
    "motivo_reabertura" TEXT,

    CONSTRAINT "fechamentos_periodo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "espelhos_ponto" (
    "id" TEXT NOT NULL,
    "fechamento_id" TEXT NOT NULL,
    "colaborador_id" TEXT NOT NULL,
    "dados" JSONB NOT NULL,
    "hash" TEXT NOT NULL,
    "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" "StatusEspelho" NOT NULL DEFAULT 'PENDENTE',
    "respondido_em" TIMESTAMP(3),
    "ip" TEXT,
    "user_agent" TEXT,
    "contestacao" TEXT,

    CONSTRAINT "espelhos_ponto_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "fechamentos_periodo_empresa_id_inicio_idx" ON "fechamentos_periodo"("empresa_id", "inicio");

-- CreateIndex
CREATE INDEX "espelhos_ponto_colaborador_id_criado_em_idx" ON "espelhos_ponto"("colaborador_id", "criado_em");

-- CreateIndex
CREATE UNIQUE INDEX "espelhos_ponto_fechamento_id_colaborador_id_key" ON "espelhos_ponto"("fechamento_id", "colaborador_id");

-- AddForeignKey
ALTER TABLE "fechamentos_periodo" ADD CONSTRAINT "fechamentos_periodo_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fechamentos_periodo" ADD CONSTRAINT "fechamentos_periodo_fechado_por_id_fkey" FOREIGN KEY ("fechado_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fechamentos_periodo" ADD CONSTRAINT "fechamentos_periodo_reaberto_por_id_fkey" FOREIGN KEY ("reaberto_por_id") REFERENCES "usuarios"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "espelhos_ponto" ADD CONSTRAINT "espelhos_ponto_fechamento_id_fkey" FOREIGN KEY ("fechamento_id") REFERENCES "fechamentos_periodo"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "espelhos_ponto" ADD CONSTRAINT "espelhos_ponto_colaborador_id_fkey" FOREIGN KEY ("colaborador_id") REFERENCES "colaboradores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "fechamentos_periodo" ADD CONSTRAINT "fechamentos_periodo_datas" CHECK ("fim" >= "inicio" AND "fim" - "inicio" <= 62);
ALTER TABLE "espelhos_ponto" ADD CONSTRAINT "espelhos_ponto_hash" CHECK ("hash" ~ '^[0-9a-f]{64}$');

-- Fechamento não é apagado. Só pode ser reaberto, uma vez, com autor e motivo.
CREATE OR REPLACE FUNCTION proteger_fechamento() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Fechamentos não podem ser excluídos. Reabra o período.';
  END IF;
  IF OLD.reaberto_em IS NOT NULL
     OR NEW.reaberto_em IS NULL
     OR NEW.reaberto_por_id IS NULL
     OR coalesce(length(NEW.motivo_reabertura), 0) < 5
     OR (NEW.empresa_id, NEW.inicio, NEW.fim, NEW.fechado_por_id, NEW.fechado_em)
        IS DISTINCT FROM (OLD.empresa_id, OLD.inicio, OLD.fim, OLD.fechado_por_id, OLD.fechado_em) THEN
    RAISE EXCEPTION 'Fechamentos só podem ser reabertos, uma única vez.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER fechamentos_protegidos BEFORE UPDATE OR DELETE ON "fechamentos_periodo" FOR EACH ROW EXECUTE FUNCTION proteger_fechamento();

-- Espelho não é apagado e o conteúdo não muda. Só a resposta do colaborador, uma vez.
CREATE OR REPLACE FUNCTION proteger_espelho() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Espelhos de ponto não podem ser excluídos.';
  END IF;
  IF OLD.status <> 'PENDENTE'
     OR NEW.status = 'PENDENTE'
     OR NEW.respondido_em IS NULL
     OR (NEW.fechamento_id, NEW.colaborador_id, NEW.dados::text, NEW.hash, NEW.criado_em)
        IS DISTINCT FROM (OLD.fechamento_id, OLD.colaborador_id, OLD.dados::text, OLD.hash, OLD.criado_em) THEN
    RAISE EXCEPTION 'Espelhos de ponto só recebem uma resposta (assinatura ou contestação).';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER espelhos_protegidos BEFORE UPDATE OR DELETE ON "espelhos_ponto" FOR EACH ROW EXECUTE FUNCTION proteger_espelho();

-- Segunda barreira (além da API): nada que mude a apuração entra num período fechado.
CREATE OR REPLACE FUNCTION periodo_fechado(colaborador TEXT, de DATE, ate DATE) RETURNS BOOLEAN AS $$
  SELECT EXISTS (
    SELECT 1 FROM fechamentos_periodo f JOIN colaboradores c ON c.empresa_id = f.empresa_id
    WHERE c.id = colaborador AND f.reaberto_em IS NULL AND f.inicio <= ate AND f.fim >= de
  );
$$ LANGUAGE sql VOLATILE; -- VOLATILE: consulta com fotografia nova, enxerga um fechamento que acabou de ser gravado

CREATE OR REPLACE FUNCTION bloquear_periodo_fechado() RETURNS trigger AS $$
DECLARE
  de DATE;
  ate DATE;
BEGIN
  IF TG_TABLE_NAME = 'ajustes_marcacao' THEN
    de := (coalesce(NEW.data_hora, (SELECT data_hora FROM marcacoes WHERE id = NEW.marcacao_id)) AT TIME ZONE 'UTC' AT TIME ZONE 'America/Sao_Paulo')::date;
    ate := de;
  ELSIF TG_TABLE_NAME = 'afastamentos' THEN
    de := NEW.inicio;
    ate := NEW.fim;
  ELSE
    de := NEW.data;
    ate := NEW.data;
  END IF;
  IF periodo_fechado(NEW.colaborador_id, de, ate) THEN
    RAISE EXCEPTION 'PERIODO_FECHADO: o período está fechado. Reabra para alterar.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER ajustes_periodo_aberto BEFORE INSERT ON "ajustes_marcacao" FOR EACH ROW EXECUTE FUNCTION bloquear_periodo_fechado();
CREATE TRIGGER abonos_periodo_aberto BEFORE INSERT OR UPDATE ON "abonos" FOR EACH ROW EXECUTE FUNCTION bloquear_periodo_fechado();
CREATE TRIGGER afastamentos_periodo_aberto BEFORE INSERT OR UPDATE ON "afastamentos" FOR EACH ROW EXECUTE FUNCTION bloquear_periodo_fechado();
CREATE TRIGGER lancamentos_banco_periodo_aberto BEFORE INSERT OR UPDATE ON "lancamentos_banco" FOR EACH ROW EXECUTE FUNCTION bloquear_periodo_fechado();
