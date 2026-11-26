-- Portaria MTP 671/2021: marcações originais não podem ser alteradas nem excluídas.
-- Correções são feitas por inclusão ou desconsideração (tabela ajustes_marcacao).
CREATE OR REPLACE FUNCTION bloquear_alteracao_marcacao() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Marcações são imutáveis (Portaria 671/2021). Use um ajuste de marcação.';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER marcacoes_imutaveis
  BEFORE UPDATE OR DELETE ON "marcacoes"
  FOR EACH ROW EXECUTE FUNCTION bloquear_alteracao_marcacao();
