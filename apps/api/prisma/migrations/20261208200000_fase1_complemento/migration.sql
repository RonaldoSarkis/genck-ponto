-- AlterTable
ALTER TABLE "marcacoes" ADD COLUMN     "importacao_id" TEXT,
ADD COLUMN     "nsr_origem" INTEGER;

-- AlterTable
ALTER TABLE "usuarios" ADD COLUMN     "senha_alterada_em" TIMESTAMP(3),
ADD COLUMN     "trocar_senha" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "importacoes_afd" (
    "id" TEXT NOT NULL,
    "empresa_id" TEXT NOT NULL,
    "equipamento_id" TEXT NOT NULL,
    "autor_id" TEXT NOT NULL,
    "nome_arquivo" TEXT NOT NULL,
    "hash_arquivo" TEXT NOT NULL,
    "layout" TEXT NOT NULL,
    "total_registros" INTEGER NOT NULL,
    "importadas" INTEGER NOT NULL,
    "duplicadas" INTEGER NOT NULL,
    "sem_colaborador" INTEGER NOT NULL,
    "invalidas" INTEGER NOT NULL,
    "avisos" JSONB,
    "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "importacoes_afd_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "justificativas" (
    "id" TEXT NOT NULL,
    "cliente_id" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "abona" BOOLEAN NOT NULL DEFAULT true,
    "ativo" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "justificativas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "abonos" (
    "id" TEXT NOT NULL,
    "colaborador_id" TEXT NOT NULL,
    "justificativa_id" TEXT NOT NULL,
    "data" DATE NOT NULL,
    "inicio" TEXT,
    "fim" TEXT,
    "observacao" TEXT,
    "autor_id" TEXT NOT NULL,
    "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cancelado_em" TIMESTAMP(3),
    "cancelado_por_id" TEXT,

    CONSTRAINT "abonos_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "importacoes_afd_empresa_id_criado_em_idx" ON "importacoes_afd"("empresa_id", "criado_em");

-- CreateIndex
CREATE UNIQUE INDEX "justificativas_cliente_id_nome_key" ON "justificativas"("cliente_id", "nome");

-- CreateIndex
CREATE INDEX "abonos_colaborador_id_data_idx" ON "abonos"("colaborador_id", "data");

-- CreateIndex
CREATE UNIQUE INDEX "equipamentos_empresa_id_numero_serie_key" ON "equipamentos"("empresa_id", "numero_serie");

-- CreateIndex
CREATE UNIQUE INDEX "marcacoes_equipamento_id_nsr_origem_key" ON "marcacoes"("equipamento_id", "nsr_origem");

-- AddForeignKey
ALTER TABLE "marcacoes" ADD CONSTRAINT "marcacoes_importacao_id_fkey" FOREIGN KEY ("importacao_id") REFERENCES "importacoes_afd"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "importacoes_afd" ADD CONSTRAINT "importacoes_afd_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "importacoes_afd" ADD CONSTRAINT "importacoes_afd_equipamento_id_fkey" FOREIGN KEY ("equipamento_id") REFERENCES "equipamentos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "importacoes_afd" ADD CONSTRAINT "importacoes_afd_autor_id_fkey" FOREIGN KEY ("autor_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "justificativas" ADD CONSTRAINT "justificativas_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "clientes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "abonos" ADD CONSTRAINT "abonos_colaborador_id_fkey" FOREIGN KEY ("colaborador_id") REFERENCES "colaboradores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "abonos" ADD CONSTRAINT "abonos_justificativa_id_fkey" FOREIGN KEY ("justificativa_id") REFERENCES "justificativas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "abonos" ADD CONSTRAINT "abonos_autor_id_fkey" FOREIGN KEY ("autor_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "abonos" ADD CONSTRAINT "abonos_cancelado_por_id_fkey" FOREIGN KEY ("cancelado_por_id") REFERENCES "usuarios"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Lotes de importação de AFD são registro de auditoria: somente inclusão.
CREATE OR REPLACE FUNCTION bloquear_alteracao_importacao() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Importações de AFD não podem ser alteradas nem excluídas.';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER importacoes_afd_somente_inclusao
  BEFORE UPDATE OR DELETE ON "importacoes_afd"
  FOR EACH ROW EXECUTE FUNCTION bloquear_alteracao_importacao();

-- Abonos não são apagados. A única alteração aceita é o cancelamento, uma vez só.
CREATE OR REPLACE FUNCTION proteger_abono() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Abonos não podem ser excluídos. Cancele o abono.';
  END IF;
  IF OLD.cancelado_em IS NOT NULL
     OR NEW.cancelado_em IS NULL
     OR NEW.cancelado_por_id IS NULL
     OR (NEW.colaborador_id, NEW.justificativa_id, NEW.data, NEW.inicio, NEW.fim, NEW.observacao, NEW.autor_id, NEW.criado_em)
        IS DISTINCT FROM
        (OLD.colaborador_id, OLD.justificativa_id, OLD.data, OLD.inicio, OLD.fim, OLD.observacao, OLD.autor_id, OLD.criado_em) THEN
    RAISE EXCEPTION 'Abonos só podem ser cancelados, uma única vez.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER abonos_protegidos
  BEFORE UPDATE OR DELETE ON "abonos"
  FOR EACH ROW EXECUTE FUNCTION proteger_abono();
