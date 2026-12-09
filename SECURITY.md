# Segurança do Genck Ponto

Este documento descreve as proteções implementadas, como foram verificadas, os riscos que ainda existem e o que falta fazer antes de colocar o sistema em produção.

> Nenhum sistema é 100% seguro. Este documento lista evidências (testes automatizados e verificações) para cada proteção, e também os limites conhecidos. Ele não substitui um teste de invasão feito por uma empresa independente, recomendado antes de atender clientes externos.

## Como reportar uma vulnerabilidade

Não abra issue pública. Envie os detalhes diretamente para a equipe da Genck Soluções pelo canal interno de segurança.

## 1. Proteções implementadas e como foram verificadas

| Área | Proteção | Evidência |
|---|---|---|
| Senhas | Argon2id (m=19 MiB, t=2, p=1, recomendação OWASP). Nunca em texto puro. | Teste e2e confere o prefixo `$argon2id$` no banco |
| Login | Mesma mensagem e mesmo tempo de resposta para e-mail inexistente e senha errada | Teste e2e "não revela se o e-mail existe" |
| Força bruta | Bloqueio da conta por 15 min após 5 falhas; limite de 5 logins/min por IP; alerta `ALERTA_FORCA_BRUTA` após 20 falhas do mesmo IP em 15 min | Teste e2e de bloqueio |
| MFA | TOTP (RFC 6238) obrigatório para administradores e gestores; códigos não reutilizáveis; 8 códigos de recuperação de uso único guardados como hash | Testes com os vetores oficiais da RFC e testes e2e do fluxo |
| Segredo do MFA | Cifrado com AES-256-GCM; a chave fica fora do banco (`DATA_ENCRYPTION_KEY`) | Testes de cifragem, de adulteração e e2e confirmando que o banco não guarda o segredo aberto |
| Sessão | Token de acesso de 15 min só na memória da aba. Renovação por cookie `httpOnly`, `Secure`, `SameSite=Strict`, caminho restrito. Rotação a cada uso; reutilização de um token antigo encerra todas as sessões (indício de roubo). Sessão máxima de 12 h. Saída e revogação valem na hora. | Testes e2e; verificação no navegador de que `localStorage` e `document.cookie` ficam vazios |
| CSRF | Rotas com cookie exigem cabeçalho próprio + origem permitida + SameSite=Strict. As demais rotas usam token Bearer, que outro site não consegue enviar. | Teste e2e com e sem o cabeçalho e com origem maliciosa |
| XSS | React escapa todo conteúdo; nenhum `dangerouslySetInnerHTML`; CSP restrita no nginx (só recursos do próprio domínio); token fora do `localStorage` | Teste e2e com `<script>` gravado como texto; revisão do código |
| SQL Injection | Todas as consultas via Prisma com parâmetros; a única consulta SQL manual usa template parametrizado | Teste e2e com payload de injeção na busca |
| Entrada de dados | Validação com zod em todo corpo e consulta; IDs validados como UUID; limite de 100 kB por requisição | Testes e2e (UUID inválido → 400, corpo grande → 413) |
| Cabeçalhos HTTP | Helmet (HSTS, CSP, nosniff, frame, referrer), `Cache-Control: no-store`, sem `X-Powered-By` | Teste e2e de cabeçalhos |
| CORS | Somente as origens configuradas; em produção só `https://` | Teste e2e com origem desconhecida |
| Autorização | Perfis ADMIN / GESTOR / COLABORADOR por rota (menor privilégio); acesso negado vira evento de segurança | Teste e2e: colaborador recebe 403 nas rotas de gestão |
| Isolamento entre clientes | Toda consulta filtra pelo cliente do usuário logado | Teste e2e: cliente A recebe 404 ao ler, alterar ou usar dados do cliente B |
| Integridade do ponto | Marcações com NSR sequencial e hash encadeado; gatilhos no banco impedem alterar ou apagar marcações, auditoria e eventos de segurança | Teste e2e tentando UPDATE/DELETE direto no banco |
| Privacidade em logs | CPF, PIS, senhas, tokens e segredos removidos antes de gravar auditoria e logs; e-mail mascarado | Testes unitários e e2e (nenhum evento contém a senha) |
| Serviços externos | Fontes servidas pelo próprio sistema (antes vinham do Google Fonts, que recebia o IP de cada usuário); QR do MFA gerado no navegador | Verificação no navegador: zero requisições para outros domínios |
| Política de senha | Mínimo de 12 caracteres (NIST 800-63B), sem regras de composição; recusa senhas comuns, sequências, repetições e senhas com o nome ou o e-mail. Validação no servidor. | Testes unitários da política e e2e (senha fraca → 400) |
| Gestão de acessos | Só administrador, sempre com MFA. Senha provisória gerada pelo sistema (~93 bits), mostrada uma vez e nunca gravada em log; troca obrigatória no primeiro acesso (o servidor bloqueia todas as outras rotas, inclusive configurar o MFA). Trocar ou redefinir senha, mudar perfil ou desativar encerra as sessões na hora. Admin não rebaixa nem desativa a si mesmo; sempre sobra um admin ativo. | Testes e2e de usuários (8 cenários) |
| Esqueci minha senha | Resposta igual exista ou não o e-mail, e o e-mail é enviado depois da resposta (o tempo não revela contas). Token de 256 bits, uso único, 30 min, só o hash no banco; link novo invalida os anteriores; até 3 links por hora por conta e 3 pedidos por minuto por IP. Token no fragmento da URL (`#`), que não vai para servidores nem para o Referer, e é apagado da barra de endereço. Troca encerra todas as sessões; o MFA continua exigido. SMTP só com TLS 1.2+ em produção; falhas de envio não registram endereço nem conteúdo. | 6 testes e2e com servidor SMTP de teste; teste no navegador do fluxo completo |
| Importação de AFD | Arquivo lido como texto, nunca executado; CRC-16 (KERMIT) de cada linha conferido, validado com AFD real de Control iD (16.187 linhas, 100%); limite de 10 MB só nessa rota (API e nginx); confere CNPJ do empregador e número de série do relógio; registros duplicados ignorados pelo NSR de origem; datas impossíveis ou no futuro recusadas; CPF/PIS mascarados nos avisos; arquivo não é guardado, só o SHA-256; lote de importação somente inclusão | Testes unitários do leitor e e2e (outro CNPJ, outro relógio, arquivo inválido, 11 MB → 413, reenvio sem duplicar, cadeia de hash íntegra) |
| Justificativas e abonos | Abono nunca é apagado nem alterado: só cancelado uma vez, com autor e data (gatilho no banco). Aviso na tela para não registrar CID/diagnóstico (dado sensível). | Teste e2e tentando DELETE e UPDATE direto no banco |
| Banco de horas | Validade limitada a 1–12 meses (CLT art. 59) e multiplicador a 1–3, conferidos na API e por restrição no banco. Lançamentos manuais (saldo inicial, ajuste, pagamento) exigem motivo, ficam com autor e data e nunca são apagados nem alterados: só cancelados uma vez (gatilho no banco). Regras e vínculos só pelo administrador; lançamentos por administrador ou gestor; o colaborador vê apenas o próprio saldo. Todas as ações vão para a auditoria. | 11 testes unitários do cálculo e 7 e2e (limites, permissões, isolamento entre clientes, UPDATE/DELETE direto no banco) |
| Férias e afastamentos | Nunca apagados nem alterados: só cancelados uma vez (gatilho no banco); período coerente e de até 5 anos e férias sempre ligadas a um período aquisitivo (restrições no banco); sem sobreposição; regras da CLT para férias conferidas no servidor. A observação pode conter dado de saúde: fica fora da trilha de auditoria e não é enviada ao colaborador; a tela orienta a não registrar CID. | 7 testes unitários das regras e 6 e2e (permissões, isolamento, auditoria sem a observação, UPDATE/DELETE direto no banco) |
| Solicitações e avisos | Colaborador só pede para si e só cancela o próprio pedido; ninguém aprova o próprio pedido (segregação de funções); aprovação e lançamento numa única transação com trava da linha (duas aprovações simultâneas não duplicam o lançamento); pedido validado com as mesmas regras da aprovação; até 30 pedidos em aberto por pessoa e 10 por minuto; pedidos nunca apagados e só o status muda, uma vez (gatilho no banco). Avisos só dentro do sistema, sem e-mail nem serviço externo, com o mínimo de dados (nome e tipo do pedido); cada usuário só lê os próprios. | 6 testes e2e (inclui aprovação concorrente, isolamento entre clientes e UPDATE/DELETE direto no banco) |
| Fechamento e assinatura do espelho | Espelho congelado no fechamento com SHA-256 sobre JSON canônico, conferido de novo a cada leitura e antes de assinar; conteúdo e hash imutáveis e resposta única (gatilho). Datas fechadas bloqueadas na API e por gatilho no banco (ajustes, abonos, afastamentos, banco de horas), com a consulta do gatilho enxergando um fechamento recém-gravado. Durante a gravação, as tabelas que mudam a apuração ficam travadas e o sistema confere se algo mudou desde o cálculo. Assinatura exige a senha de novo (Argon2id), registra data, IP e navegador; 5 erros em 15 minutos bloqueiam e geram evento de segurança. Só o administrador reabre, com motivo, uma vez; o histórico fica. | 4 testes e2e (bloqueio pela API e direto no banco, senha errada, adulteração, reabertura, isolamento) e teste unitário do hash |
| AFD e AEJ (Portaria 671) | Só administrador e gestor, da própria empresa; exportação registrada na auditoria; período limitado (AFD 366 dias, AEJ 62) e 5 a 10 downloads por minuto; arquivo gerado na hora, nunca guardado nem em cache (`no-store`); nome do arquivo saneado; textos sem quebras nem separador. Hash do REP-P refeito desde a primeira marcação, conferido nos testes contra os leiautes oficiais. | 12 testes unitários (posições, tamanhos, CRC, hash, trailer) e 3 e2e (o leitor de AFD do sistema aceita o arquivo, contagens do trailer, permissões e isolamento) |
| Relatórios | Períodos limitados (62 dias) e número de colaboradores limitado; CSV gerado no navegador com proteção contra injeção de fórmulas (`=`, `+`, `-`, `@`) | Teste e2e de limites e isolamento |
| Configuração | O servidor se recusa a subir com segredo fraco, chave inválida, banco sem TLS em produção, CORS sem https ou MFA desligado em produção | Testado manualmente na inicialização |
| Dependências | 0 vulnerabilidades conhecidas (`pnpm audit`); verificação a cada build no CI; Dependabot semanal | Saída do `pnpm audit` |
| Segredos no código | `.env` fora do Git; varredura do histórico com gitleaks no CI | gitleaks: nenhum vazamento no histórico |
| Análise de código | CodeQL (consultas `security-extended`) a cada push e semanalmente | Fluxo `.github/workflows/codeql.yml` |

## 2. Vulnerabilidades encontradas na auditoria da versão anterior (todas corrigidas)

| # | Problema | Risco | Correção |
|---|---|---|---|
| 1 | Token de sessão salvo no `localStorage` | Alto: um XSS roubaria a sessão | Token só em memória + cookie httpOnly |
| 2 | Token válido por 8 h sem como revogar | Alto | Token de 15 min + sessões revogáveis |
| 3 | Sem limite de tentativas de login | Alto: força bruta | Bloqueio por conta + limite por IP + alerta |
| 4 | Sem MFA | Alto | TOTP obrigatório para gestores |
| 5 | CORS aceitava qualquer origem se a variável faltasse | Médio | Lista obrigatória, só https em produção |
| 6 | Sem cabeçalhos de segurança | Médio | Helmet + nginx com CSP |
| 7 | Segredo JWT de exemplo aceito | Alto | Validação na inicialização |
| 8 | Tempo de resposta revelava e-mails cadastrados | Baixo | Hash fictício |
| 9 | Auditoria gravava dados enviados, inclusive CPF | Médio (LGPD) | Sanitização |
| 10 | Google Fonts recebia o IP dos usuários | Baixo (LGPD) | Fontes locais |
| 11 | 10 vulnerabilidades em dependências (2 críticas em ferramentas de teste, 1 alta no validador usado em produção) | Alto | Atualizações; remoção do Nest CLI |
| 12 | Parâmetros sem validação de formato | Baixo | UUID e limites de tamanho |
| 13 | Banco local exposto em todas as interfaces com senha padrão | Médio | Porta só em 127.0.0.1 |
| 14 | Seed com senha fixa e fraca | Médio | Senha aleatória ou definida por variável |
| 15 | Auditoria podia ser apagada | Médio | Gatilhos de somente inclusão |
| 16 | Configuração do nginx: cabeçalhos de segurança sumiam nas rotas com `add_header` próprio (descoberto nos testes da demo) | Médio | Cabeçalhos incluídos em cada `location` |
| 17 | `cross-spawn` com injeção de comando no Windows (alerta publicado depois da primeira auditoria) | Crítico (só na instalação) | Versão corrigida forçada |
| 18 | Período enorme na URL do cartão de ponto (ex.: ano 1000 a 9999) gerava milhões de datas na memória antes do corte | Médio (negação de serviço) | Teto na geração de datas + limite de período nos relatórios e abonos |
| 19 | Alteração parcial (PATCH) de justificativa voltava campos não enviados ao valor padrão: desativar uma justificativa "só registra o motivo" fazia ela passar a abonar (comportamento do `.partial()` do zod 4 com valores padrão). Encontrado na revisão desta fase. | Médio (integridade da apuração) | Esquemas de alteração sem valores padrão; teste e2e de regressão |

## 3. Riscos e limitações que ainda existem

1. **Isolamento entre clientes depende do código da aplicação.** Está testado, mas ainda não existe Row Level Security no PostgreSQL como segunda barreira. Recomendado antes de cadastrar clientes externos.
2. **CPF, PIS, nomes e localização não são cifrados campo a campo.** Ficam protegidos pela criptografia em disco do RDS (KMS), TLS e controle de acesso. Cifrar por campo quebraria a busca e a unicidade; dá para adicionar depois com índice cego.
3. **O limite de requisições fica na memória de cada servidor.** Com mais de uma instância, ele precisa passar para o Redis.
4. **Nada foi implantado ainda.** WAF, GuardDuty, alarmes do CloudWatch, criptografia do RDS, Secrets Manager e backups automáticos precisam ser configurados e verificados no deploy.
5. **Os scripts de backup cifrado ainda não foram testados na AWS.** É preciso um teste de restauração antes do uso real, e depois todo mês.
6. **O TOTP não resiste a phishing em tempo real.** Chaves de acesso (passkeys/WebAuthn) seriam mais fortes; ficam como evolução.
7. **O "esqueci minha senha" depende da segurança da caixa de e-mail da pessoa.** Quem controla o e-mail consegue trocar a senha, mas ainda precisa do MFA para entrar como gestor ou administrador. Em produção, falta configurar o Amazon SES com SPF, DKIM e DMARC no domínio genck.com.br.
8. **A senha não é conferida em bases de senhas vazadas** (ex.: Have I Been Pwned), porque isso envia parte do hash da senha a um serviço externo. Pode ser ligado com sua autorização (o protocolo de k-anonimato não revela a senha).
9. **A assinatura digital do AFD não é conferida, e o CRC só foi validado com Control iD.** O CRC-16 bate com o arquivo real da Control iD; falta um arquivo de relógio Henry para confirmar. A linha de assinatura digital é reconhecida, mas a verificação criptográfica dela depende do certificado do fabricante.
10. **O lote de importação de AFD não guarda o arquivo original.** Guardar exigiria armazenamento cifrado (S3 com KMS) e política de retenção; fica para quando o armazenamento de produção existir.
11. **Se duas abas renovarem a sessão no mesmo instante, o usuário pode ser desconectado.** É efeito colateral da detecção de roubo de sessão: afeta só a praticidade, não a segurança.
12. **As GitHub Actions estão fixadas por versão, não por hash de commit.** O Dependabot acompanha as atualizações.
13. **Ainda não houve teste de invasão independente.**
14. **O saldo do banco de horas é recalculado a partir das marcações a cada consulta** (até 18 meses). Os meses fechados não aceitam mais ajustes, e o saldo no fim de cada fechamento fica guardado no espelho; mas mudar os parâmetros de uma regra (validade, o que entra no banco) ainda recalcula o passado. O cálculo é pesado: a lista de saldos vem em páginas de 20 colaboradores, e o limite geral de requisições por minuto se aplica.
15. **Férias: a redução de dias por faltas (CLT art. 130) e a perda do direito por licenças longas (art. 133) não são automáticas.** O sistema sempre considera 30 dias por período; o gestor precisa conferir esses casos.
16. **Não há anexo de atestado nas solicitações.** Guardar documentos de saúde exige armazenamento cifrado e política de retenção (LGPD); por isso o atestado continua sendo entregue ao RH pelo canal atual.
17. **Os avisos não vão por e-mail.** Só o "esqueci minha senha" foi autorizado a usar e-mail; avisos por e-mail ou WhatsApp dependem da sua autorização.
18. **A assinatura do espelho é eletrônica simples** (identidade confirmada pela senha, com registro de data, IP e hash), sem certificado ICP-Brasil. É o modelo comum em sistemas de ponto; uma assinatura qualificada exigiria certificado digital de cada colaborador.
19. **Marcações importadas de AFD para datas já fechadas são aceitas** (são registros originais do relógio e a Portaria 671 não permite descartá-los), mas não alteram o espelho já assinado: é preciso reabrir o período para refletir.
20. **Os arquivos AFD e AEJ saem sem a assinatura digital** (.p7s com certificado ICP-Brasil); a última linha só indica que ela vai em arquivo separado. Também não foram passados no validador oficial do MTE: as posições seguem os leiautes publicados e estão cobertas por testes. Quando a empresa também importa AFD de relógio, a numeração (NSR) das marcações do REP-P tem saltos, porque a sequência é única por empresa.

## 4. Checklist de produção

- [ ] `NODE_ENV=production`, `JWT_SECRET` (48+ bytes aleatórios) e `DATA_ENCRYPTION_KEY` vindos do AWS Secrets Manager
- [ ] RDS com criptografia KMS, backups automáticos de 30 dias com restauração ponto a ponto, acesso só pela rede privada, `sslmode=verify-full`
- [ ] Papéis do banco de `infra/banco/papeis.sql`: a aplicação roda com `genck_app`, sem permissão de DDL
- [ ] nginx com `infra/nginx/genck-ponto.conf`, TLS 1.2+ e certificado válido
- [ ] `TRUST_PROXY` igual ao número de proxies à frente da API
- [ ] AWS WAF (regras gerenciadas), GuardDuty e alarmes do CloudWatch para `ALERTA_FORCA_BRUTA` e `SESSAO_REUTILIZADA`
- [ ] Backup lógico diário com `infra/backup/backup.sh` num bucket com versionamento e Object Lock; chave privada do age guardada fora da AWS
- [ ] Teste de restauração com `infra/backup/restaurar.sh`, seguido da verificação de integridade das marcações
- [ ] MFA ativo em todas as contas administrativas: AWS (raiz e IAM), GitHub e registrador de domínio
- [ ] Teste de invasão independente antes de atender clientes externos

## 5. Como rodar as verificações

```bash
pnpm audit --audit-level=moderate      # dependências
pnpm lint && pnpm test                 # tipos e testes unitários (inclui TOTP e cifragem)
pnpm --filter @genck/api build
pnpm --filter @genck/api test:e2e      # testes de segurança ponta a ponta (cria e apaga um banco temporário)
```
