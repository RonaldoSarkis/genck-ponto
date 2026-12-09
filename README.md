# Genck Ponto

Sistema de controle de ponto próprio da **Genck Soluções**. Mantém os módulos, a lógica de dados e os fluxos do sistema de ponto usado hoje, com a identidade visual da Genck e aderência à Portaria MTP nº 671/2021.

Plano completo (funcionalidades, arquitetura e fases): veja o documento de planejamento do projeto.

## Estrutura

```
apps/
  api/   API REST (NestJS + Prisma + PostgreSQL)
  web/   Painel web e "Meu ponto" (React + Vite + Tailwind), instalável como PWA
```

## O que já existe (Fase 1 concluída)

- Login com Argon2id, verificação em duas etapas (TOTP) obrigatória para gestores, sessões curtas e revogáveis, bloqueio contra força bruta
- Perfis ADMIN, GESTOR e COLABORADOR com menor privilégio
- Empresas, departamentos, colaboradores (validação de CPF) e horários por dia da semana
- Registro de ponto pelo colaborador (REP-P) com geolocalização e **comprovante de registro**
- Marcações **imutáveis**: NSR sequencial por empresa, hash encadeado e bloqueio de alteração no banco
- Ajustes por **inclusão** ou **desconsideração**, sempre com motivo e autor
- Cartão de ponto mensal com apuração diária: horas previstas e trabalhadas, extras, débitos, faltas, inconsistências, adicional noturno com hora reduzida e tolerância diária (CLT art. 58, §1º)
- Painel com resumo do dia e trilha de auditoria
- **Usuários**: "esqueci minha senha" por e-mail, cadastro de acessos pelo administrador, senha provisória com troca obrigatória, política de senha (NIST 800-63B), redefinir senha ou MFA, desbloquear
- **Feriados**: cadastro e inclusão automática dos feriados nacionais do ano
- **Relógios (REP)** e **importação de AFD** nos layouts da Portaria 671 e da antiga 1.510, com conferência de CRC-16, CNPJ e número de série e sem duplicar registros
- **Justificativas e abonos** (atestado, declaração, folga compensatória...) por dia, período ou faixa de horário
- **Relatórios**: resumo do período com exportação CSV e espelho de ponto para impressão/PDF

## Fase 2 (em andamento)

- **Banco de horas**: regras por cliente (validade de 1 a 12 meses, o que entra no banco, multiplicador para folga e feriado), saldo com uso dos créditos mais antigos primeiro, horas a vencer e vencidas, folga compensatória que desconta do banco, lançamentos de saldo inicial, ajuste e pagamento em folha (só cancelados, nunca apagados). O colaborador vê o próprio saldo em "Meu ponto".
- **Férias e afastamentos**: licenças (médica, maternidade, paternidade, acidente, luto, casamento etc.), suspensão e férias por período, sem falta nem débito no cartão. Férias com períodos aquisitivos, saldo, prazo para gozar, aviso de férias vencidas e as regras da CLT (até 3 frações, uma de 14 dias e as outras de 5, sem começar nos 2 dias antes de feriado ou repouso). O colaborador vê as próprias férias em "Meu ponto".
- **Solicitações com aprovação**: o colaborador pede inclusão de marcação esquecida, justificativa ou férias; o gestor aprova ou recusa (com motivo) e, ao aprovar, o sistema já executa o lançamento. Ninguém aprova o próprio pedido. Avisos dentro do sistema (sino) para gestor e colaborador.
- **Fechamento do período com assinatura**: prévia com pendências, espelho de cada colaborador congelado com código de integridade (SHA-256), bloqueio de ajustes, justificativas, afastamentos e lançamentos de banco nas datas fechadas (na API e no banco de dados), assinatura eletrônica pelo colaborador com confirmação da senha, contestação com motivo e reabertura só pelo administrador, guardando o histórico.
- **Arquivos da Portaria 671**: AFD das marcações do aplicativo e do navegador (REP-P, leiaute 004, hash SHA-256 encadeado) e AEJ (versão 002), conforme os leiautes publicados pelo MTE, em ISO-8859-1. Ficam em "Relógios e AFD".
- A exportação para os sistemas de folha ficou para quando os clientes enviarem os layouts e códigos de rubrica de cada sistema.

## Demo para testar no seu computador

Veja [demo/LEIA-ME.md](demo/LEIA-ME.md): sobe tudo com um comando (Docker Desktop), já com dados de exemplo.

## Como rodar localmente (desenvolvimento)

Requisitos: Node 22, pnpm 10 e Docker (ou um PostgreSQL 16 local).

```bash
docker compose up -d              # PostgreSQL e Redis
pnpm install
cp apps/api/.env.example apps/api/.env
# preencha JWT_SECRET (openssl rand -base64 48) e DATA_ENCRYPTION_KEY (openssl rand -base64 32)
pnpm db:migrate                   # cria as tabelas
pnpm db:seed                      # dados de demonstração (mostra uma senha gerada, uma única vez)
pnpm dev                          # API em :3000 e painel em :5173
```

Usuários de demonstração (somente desenvolvimento; a senha vem de `SEED_SENHA` ou é gerada pelo seed). No primeiro acesso, o administrador precisa ativar a verificação em duas etapas:

| E-mail | Perfil |
|---|---|
| admin@genck.local | Administrador |
| colaborador@genck.local | Colaborador (Ana Souza) |

## Testes

```bash
pnpm test                              # regras de apuração, TOTP e cifragem
pnpm lint                              # checagem de tipos
pnpm --filter @genck/api test:e2e      # testes de segurança ponta a ponta
```

## Segurança

Veja [SECURITY.md](SECURITY.md): proteções implementadas, evidências, riscos que ainda existem e o checklist de produção.

## Próximos passos

- Fase 2: banco de horas, solicitações com aprovação, afastamentos, férias, fechamento com assinatura, exportação para folha (Alterdata, Contimatic, Omie, Appdata, Domínio, Único, SCI Único), AFD/AEJ
- Fase 3: relógios Control iD (iDClass 671/373, iDFlex, iDFace) e Henry, login Microsoft, reconhecimento facial

## Hospedagem recomendada

AWS região São Paulo (sa-east-1): servidor com Docker (Lightsail ou EC2), PostgreSQL gerenciado (RDS) e S3 para arquivos.
