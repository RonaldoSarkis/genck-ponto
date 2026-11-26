# Genck Ponto

Sistema de controle de ponto próprio da **Genck Soluções**. Mantém os módulos, a lógica de dados e os fluxos do sistema de ponto usado hoje, com a identidade visual da Genck e aderência à Portaria MTP nº 671/2021.

Plano completo (funcionalidades, arquitetura e fases): veja o documento de planejamento do projeto.

## Estrutura

```
apps/
  api/   API REST (NestJS + Prisma + PostgreSQL)
  web/   Painel web e "Meu ponto" (React + Vite + Tailwind), instalável como PWA
```

## O que já existe (Fase 1, em andamento)

- Login com e-mail e senha (Argon2 + JWT) e perfis ADMIN, GESTOR e COLABORADOR
- Empresas, departamentos, colaboradores (validação de CPF) e horários por dia da semana
- Registro de ponto pelo colaborador (REP-P) com geolocalização e **comprovante de registro**
- Marcações **imutáveis**: NSR sequencial por empresa, hash encadeado e bloqueio de alteração no banco
- Ajustes por **inclusão** ou **desconsideração**, sempre com motivo e autor
- Cartão de ponto mensal com apuração diária: horas previstas e trabalhadas, extras, débitos, faltas, inconsistências, adicional noturno com hora reduzida e tolerância diária (CLT art. 58, §1º)
- Painel com resumo do dia e trilha de auditoria

## Como rodar localmente

Requisitos: Node 22, pnpm 10 e Docker (ou um PostgreSQL 16 local).

```bash
docker compose up -d              # PostgreSQL e Redis
pnpm install
cp apps/api/.env.example apps/api/.env
pnpm db:migrate                   # cria as tabelas
pnpm db:seed                      # dados de demonstração
pnpm dev                          # API em :3000 e painel em :5173
```

Usuários de demonstração (somente desenvolvimento, senha definida em `SEED_SENHA`, padrão `genck123`):

| E-mail | Perfil |
|---|---|
| admin@genck.local | Administrador |
| colaborador@genck.local | Colaborador (Ana Souza) |

## Testes

```bash
pnpm test     # regras de apuração
pnpm lint     # checagem de tipos
```

## Próximos passos

- Fase 1: importação de AFD, feriados e relatórios, telas de usuários e permissões
- Fase 2: banco de horas, solicitações com aprovação, afastamentos, férias, fechamento com assinatura, exportação para folha (Alterdata, Contimatic, Omie, Appdata, Domínio, Único, SCI Único), AFD/AEJ
- Fase 3: relógios Control iD (iDClass 671/373, iDFlex, iDFace) e Henry, login Microsoft, reconhecimento facial

## Hospedagem recomendada

AWS região São Paulo (sa-east-1): servidor com Docker (Lightsail ou EC2), PostgreSQL gerenciado (RDS) e S3 para arquivos.
