-- CreateEnum
CREATE TYPE "TipoAfastamento" AS ENUM ('FERIAS', 'LICENCA_MEDICA', 'ACIDENTE_TRABALHO', 'LICENCA_MATERNIDADE', 'LICENCA_PATERNIDADE', 'LICENCA_CASAMENTO', 'LICENCA_LUTO', 'SERVICO_MILITAR', 'LICENCA_NAO_REMUNERADA', 'SUSPENSAO', 'OUTRO');

-- CreateTable
CREATE TABLE "afastamentos" (
    "id" TEXT NOT NULL,
    "colaborador_id" TEXT NOT NULL,
    "tipo" "TipoAfastamento" NOT NULL,
    "inicio" DATE NOT NULL,
    "fim" DATE NOT NULL,
    "aquisitivo_inicio" DATE,
    "observacao" TEXT,
    "autor_id" TEXT NOT NULL,
    "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cancelado_em" TIMESTAMP(3),
    "cancelado_por_id" TEXT,

    CONSTRAINT "afastamentos_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "afastamentos_colaborador_id_inicio_idx" ON "afastamentos"("colaborador_id", "inicio");

-- AddForeignKey
ALTER TABLE "afastamentos" ADD CONSTRAINT "afastamentos_colaborador_id_fkey" FOREIGN KEY ("colaborador_id") REFERENCES "colaboradores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "afastamentos" ADD CONSTRAINT "afastamentos_autor_id_fkey" FOREIGN KEY ("autor_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "afastamentos" ADD CONSTRAINT "afastamentos_cancelado_por_id_fkey" FOREIGN KEY ("cancelado_por_id") REFERENCES "usuarios"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Período coerente, até 5 anos, e férias sempre ligadas a um período aquisitivo.
ALTER TABLE "afastamentos" ADD CONSTRAINT "afastamentos_periodo" CHECK ("fim" >= "inicio" AND "fim" - "inicio" <= 1830);
ALTER TABLE "afastamentos" ADD CONSTRAINT "afastamentos_ferias_aquisitivo" CHECK (("tipo" = 'FERIAS') = ("aquisitivo_inicio" IS NOT NULL));

-- Afastamentos não são apagados. A única alteração aceita é o cancelamento, uma vez só.
CREATE OR REPLACE FUNCTION proteger_afastamento() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Afastamentos não podem ser excluídos. Cancele o afastamento.';
  END IF;
  IF OLD.cancelado_em IS NOT NULL
     OR NEW.cancelado_em IS NULL
     OR NEW.cancelado_por_id IS NULL
     OR (NEW.colaborador_id, NEW.tipo, NEW.inicio, NEW.fim, NEW.aquisitivo_inicio, NEW.observacao, NEW.autor_id, NEW.criado_em)
        IS DISTINCT FROM
        (OLD.colaborador_id, OLD.tipo, OLD.inicio, OLD.fim, OLD.aquisitivo_inicio, OLD.observacao, OLD.autor_id, OLD.criado_em) THEN
    RAISE EXCEPTION 'Afastamentos só podem ser cancelados, uma única vez.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER afastamentos_protegidos
  BEFORE UPDATE OR DELETE ON "afastamentos"
  FOR EACH ROW EXECUTE FUNCTION proteger_afastamento();
