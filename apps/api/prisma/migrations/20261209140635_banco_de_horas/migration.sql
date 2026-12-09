-- CreateEnum
CREATE TYPE "TipoLancamentoBanco" AS ENUM ('SALDO_INICIAL', 'AJUSTE', 'PAGAMENTO');

-- AlterTable
ALTER TABLE "colaboradores" ADD COLUMN     "banco_inicio" DATE,
ADD COLUMN     "regra_banco_id" TEXT;

-- AlterTable
ALTER TABLE "justificativas" ADD COLUMN     "compensa_banco" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "regras_banco_horas" (
    "id" TEXT NOT NULL,
    "cliente_id" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "validade_meses" INTEGER NOT NULL,
    "extras_para_banco" BOOLEAN NOT NULL DEFAULT true,
    "debitos_do_banco" BOOLEAN NOT NULL DEFAULT true,
    "faltas_do_banco" BOOLEAN NOT NULL DEFAULT false,
    "multiplicador_descanso" DECIMAL(3,2) NOT NULL DEFAULT 1,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "regras_banco_horas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lancamentos_banco" (
    "id" TEXT NOT NULL,
    "colaborador_id" TEXT NOT NULL,
    "data" DATE NOT NULL,
    "tipo" "TipoLancamentoBanco" NOT NULL,
    "minutos" INTEGER NOT NULL,
    "motivo" TEXT NOT NULL,
    "autor_id" TEXT NOT NULL,
    "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cancelado_em" TIMESTAMP(3),
    "cancelado_por_id" TEXT,

    CONSTRAINT "lancamentos_banco_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "regras_banco_horas_cliente_id_nome_key" ON "regras_banco_horas"("cliente_id", "nome");

-- CreateIndex
CREATE INDEX "lancamentos_banco_colaborador_id_data_idx" ON "lancamentos_banco"("colaborador_id", "data");

-- AddForeignKey
ALTER TABLE "colaboradores" ADD CONSTRAINT "colaboradores_regra_banco_id_fkey" FOREIGN KEY ("regra_banco_id") REFERENCES "regras_banco_horas"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "regras_banco_horas" ADD CONSTRAINT "regras_banco_horas_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "clientes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lancamentos_banco" ADD CONSTRAINT "lancamentos_banco_colaborador_id_fkey" FOREIGN KEY ("colaborador_id") REFERENCES "colaboradores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lancamentos_banco" ADD CONSTRAINT "lancamentos_banco_autor_id_fkey" FOREIGN KEY ("autor_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lancamentos_banco" ADD CONSTRAINT "lancamentos_banco_cancelado_por_id_fkey" FOREIGN KEY ("cancelado_por_id") REFERENCES "usuarios"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Limites legais e de sanidade, garantidos também pelo banco de dados.
ALTER TABLE "regras_banco_horas" ADD CONSTRAINT "regras_banco_validade" CHECK ("validade_meses" BETWEEN 1 AND 12);
ALTER TABLE "regras_banco_horas" ADD CONSTRAINT "regras_banco_multiplicador" CHECK ("multiplicador_descanso" BETWEEN 1 AND 3);
ALTER TABLE "lancamentos_banco" ADD CONSTRAINT "lancamentos_banco_minutos" CHECK ("minutos" <> 0 AND abs("minutos") <= 100000);
ALTER TABLE "lancamentos_banco" ADD CONSTRAINT "lancamentos_banco_pagamento_negativo" CHECK ("tipo" <> 'PAGAMENTO' OR "minutos" < 0);

-- Lançamentos do banco não são apagados. A única alteração aceita é o cancelamento, uma vez só.
CREATE OR REPLACE FUNCTION proteger_lancamento_banco() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Lançamentos do banco de horas não podem ser excluídos. Cancele o lançamento.';
  END IF;
  IF OLD.cancelado_em IS NOT NULL
     OR NEW.cancelado_em IS NULL
     OR NEW.cancelado_por_id IS NULL
     OR (NEW.colaborador_id, NEW.data, NEW.tipo, NEW.minutos, NEW.motivo, NEW.autor_id, NEW.criado_em)
        IS DISTINCT FROM
        (OLD.colaborador_id, OLD.data, OLD.tipo, OLD.minutos, OLD.motivo, OLD.autor_id, OLD.criado_em) THEN
    RAISE EXCEPTION 'Lançamentos do banco de horas só podem ser cancelados, uma única vez.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER lancamentos_banco_protegidos
  BEFORE UPDATE OR DELETE ON "lancamentos_banco"
  FOR EACH ROW EXECUTE FUNCTION proteger_lancamento_banco();

-- A justificativa padrão "Folga compensatória" passa a descontar do banco de horas.
UPDATE "justificativas" SET "compensa_banco" = true WHERE "nome" = 'Folga compensatória' AND "abona" = true;
