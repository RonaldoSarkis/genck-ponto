-- Papéis do banco com o menor privilégio possível.
-- Rode como administrador do banco (ex.: usuário mestre do RDS), trocando as senhas por valores
-- gerados (openssl rand -base64 32) e guardados no AWS Secrets Manager. Nunca versione as senhas reais.

-- 1) Dono do schema: usado só para rodar migrações no deploy.
CREATE ROLE genck_migracao LOGIN PASSWORD :'senha_migracao';
GRANT CONNECT, CREATE ON DATABASE genck_ponto TO genck_migracao;
ALTER SCHEMA public OWNER TO genck_migracao;

-- 2) Aplicação: só lê e grava dados. Não cria nem apaga tabelas.
CREATE ROLE genck_app LOGIN PASSWORD :'senha_app';
GRANT CONNECT ON DATABASE genck_ponto TO genck_app;
GRANT USAGE ON SCHEMA public TO genck_app;

-- Tabelas futuras criadas pela migração herdam as permissões.
ALTER DEFAULT PRIVILEGES FOR ROLE genck_migracao IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO genck_app;
ALTER DEFAULT PRIVILEGES FOR ROLE genck_migracao IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO genck_app;

-- Depois de rodar as migrações (como genck_migracao), aplique as permissões nas tabelas existentes:
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO genck_app;

-- Registros que nunca podem ser alterados nem apagados: a aplicação só pode ler e incluir.
-- (Além disso, gatilhos no banco bloqueiam UPDATE/DELETE mesmo para o dono.)
REVOKE UPDATE, DELETE, TRUNCATE ON marcacoes, auditoria, eventos_seguranca FROM genck_app;

-- 3) Somente leitura, para relatórios e suporte.
CREATE ROLE genck_leitura LOGIN PASSWORD :'senha_leitura';
GRANT CONNECT ON DATABASE genck_ponto TO genck_leitura;
GRANT USAGE ON SCHEMA public TO genck_leitura;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO genck_leitura;
REVOKE SELECT ON usuarios, sessoes FROM genck_leitura; -- hashes de senha e sessões ficam fora

-- Ninguém além do dono acessa o schema por padrão.
REVOKE ALL ON SCHEMA public FROM PUBLIC;
REVOKE ALL ON DATABASE genck_ponto FROM PUBLIC;
