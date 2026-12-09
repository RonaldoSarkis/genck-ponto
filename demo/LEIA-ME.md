# Demo local do Genck Ponto

Roda o sistema completo no seu computador (painel, API e banco de dados), com uma empresa fictícia, 6 colaboradores e cerca de 3 semanas de marcações de exemplo.

## O que você precisa

- Windows 10 ou 11 com o **Docker Desktop** instalado e aberto: https://www.docker.com/products/docker-desktop/
- Cerca de 3 GB livres em disco
- Um aplicativo autenticador no celular (Google Authenticator ou Microsoft Authenticator), porque o administrador entra com verificação em duas etapas

## Passo a passo

1. Baixe o projeto: com o GitHub aberto e logado, acesse
   https://github.com/RonaldoSarkis/genck-ponto/archive/refs/heads/demo-local.zip
   e extraia o ZIP, por exemplo em `C:\genck-ponto`.
2. Abra o **Docker Desktop** e espere aparecer "Engine running".
3. Abra o **PowerShell** na pasta extraída. No Explorador de Arquivos, clique com o botão direito dentro da pasta e escolha "Abrir no Terminal".
4. Rode:
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\demo\iniciar.ps1
   ```
   A primeira vez leva de 3 a 10 minutos, para baixar e montar tudo. Nas próximas, leva segundos.
5. O navegador abre em **http://localhost:8080**. O terminal mostra os usuários e a senha da demo.

## Usuários da demo

| Usuário | Perfil | O que testar |
|---|---|---|
| `admin@demo.genck` | Administrador | Tudo: cartão de ponto, ajustes, justificativas, relatórios, relógios e AFD, feriados, usuários |
| `colaborador@demo.genck` | Colaborador | "Meu ponto": registrar o ponto e ver o comprovante |

A senha é a mesma para os dois. Ela é gerada aleatoriamente no seu computador e fica no arquivo `demo\.env.demo`.

No primeiro acesso do administrador, leia o código QR com o aplicativo autenticador e **guarde os códigos de recuperação**.

## Dicas para testar

- **Cartão de ponto:** escolha cada colaborador. A Carla tem atrasos, o Bruno faz horas extras, o Diego às vezes esquece de registrar a saída (há um ajuste já lançado), e o Felipe tem faltas.
- Clique numa marcação para **desconsiderá-la**, ou no **+** para **incluir** uma marcação. Em ambos os casos o motivo é obrigatório, e a marcação original nunca é apagada.
- No ícone de **documento** ao lado do **+**, lance uma **justificativa** (atestado, declaração etc.) para o dia inteiro, um período de dias ou só algumas horas. O Felipe já tem um atestado lançado.
- **Relógios e AFD:** o relógio "Recepção" (Control iD iDClass 671) já está cadastrado. Clique em **Importar AFD** e escolha o arquivo `demo\exemplos\AFD_exemplo_recepcao.txt`. Ele traz marcações de 03 a 14/11/2026 da Elisa e do Bruno, e de um CPF que não está cadastrado (aparece como aviso, com o CPF mascarado). Importe de novo: nada é duplicado.
- **Banco de horas:** Ana, Bruno, Carla e Elisa estão na regra "Acordo individual 6 meses". O Bruno tem 12 horas de saldo trazido do sistema anterior mais as extras dele. Clique em **Detalhes** para ver os créditos com data de vencimento e fazer um ajuste ou um pagamento. No cartão de ponto aparece a coluna **Banco** dia a dia. Entrando como `colaborador@demo.genck`, a Ana vê o próprio saldo em "Meu ponto". A justificativa "Folga compensatória" desconta do banco.
- **Férias e afastamentos:** a Elisa já tem 20 dias de férias programados. Escolha a Elisa para ver os períodos aquisitivos e o saldo. Tente lançar férias começando numa sexta-feira, ou com menos de 5 dias: o sistema recusa e explica a regra da CLT. No cartão de ponto, os dias de férias aparecem como "Férias", sem falta.
- **Solicitações:** a Ana já pediu uma justificativa (veja o sino de avisos). Em **Solicitações**, aprove ou recuse: ao aprovar, a justificativa aparece no cartão de ponto dela. Entre como `colaborador@demo.genck`, abra **Minhas solicitações** e peça a inclusão de uma marcação esquecida ou férias; o administrador recebe o aviso.
- **Fechamento:** em **Fechamento**, clique em "Fechar período", escolha a empresa e um mês já encerrado. A prévia mostra o que ainda está pendente. Depois de fechar, tente incluir uma marcação num dia do mês fechado: o sistema recusa. Entre como `colaborador@demo.genck`, abra **Meus espelhos**, confira e assine com a senha (ou conteste). Como administrador, abra os detalhes do fechamento para ver quem assinou e, se precisar, reabra informando o motivo. A demo só tem marcações das últimas 3 semanas, então os dias anteriores aparecem como falta.
- **Arquivos fiscais:** no fim da tela **Relógios e AFD**, baixe o AFD (marcações feitas pelo aplicativo e navegador) e o AEJ do período. O aviso amarelo lembra que o registro no INPI e o CNPJ do desenvolvedor ainda não foram configurados.
- **Relatórios:** escolha novembro de 2026 para ver o resumo do período (exporta CSV para o Excel) e o **espelho de ponto** pronto para imprimir ou salvar em PDF.
- **Feriados:** clique em "Incluir nacionais" para cadastrar os feriados nacionais de qualquer ano.
- **Usuários:** crie um acesso. O sistema gera uma **senha provisória** que aparece uma única vez. Saia, entre com ela e veja a troca obrigatória de senha. Senhas fracas (curtas, comuns, com o nome ou o e-mail) são recusadas.
- **Esqueci minha senha:** na tela de login, clique em "Esqueci minha senha" e informe `colaborador@demo.genck`. A demo não manda e-mail para a internet: a mensagem aparece na caixa de teste em **http://localhost:8025**. Abra o link, crie a senha nova (ela vale para esse usuário a partir daí).
- Tente errar a senha 5 vezes: a conta fica bloqueada por 15 minutos. O administrador pode desbloquear em **Usuários**.

## Atualizar para uma versão nova da demo

Os dados da demo ficam guardados no Docker, ligados à senha do arquivo `demo\.env.demo`. Para atualizar:

- **Mantendo seus dados:** baixe o ZIP novo, extraia e copie o arquivo `demo\.env.demo` da pasta antiga para a pasta `demo` da nova. Depois rode o `iniciar.ps1` da pasta nova. As novidades (relógio de exemplo, justificativas) são incluídas sem mexer no que você já fez.
- **Recomeçando do zero:** na pasta antiga, rode `parar.ps1 -ApagarDados`. Depois extraia o ZIP novo e rode o `iniciar.ps1` dele. Uma senha nova será gerada.

## Parar e recomeçar

```powershell
powershell -ExecutionPolicy Bypass -File .\demo\parar.ps1              # para (os dados ficam guardados)
powershell -ExecutionPolicy Bypass -File .\demo\parar.ps1 -ApagarDados # para e apaga tudo (recomeça do zero na próxima vez)
```

Se você apagar os dados, apague também `demo\.env.demo` para gerar senhas novas.

## Segurança da demo

- O sistema só fica acessível **neste computador** (endereço 127.0.0.1). Ninguém na sua rede consegue abrir.
- Senhas e chaves são geradas no seu computador com gerador criptográfico e não vão para o Git.
- O banco de dados não tem porta aberta: só a API o acessa, dentro do Docker.
- A API roda sem privilégios de administrador e com o sistema de arquivos somente leitura.
- **É uma demo:** funciona em HTTP (sem cadeado) porque roda só no seu computador. Não use com dados reais de colaboradores. Para produção, siga o `SECURITY.md`.
