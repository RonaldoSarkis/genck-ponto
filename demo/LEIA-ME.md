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
| `admin@demo.genck` | Administrador | Painel, cartão de ponto (veja o mês anterior), ajustes, colaboradores, horários e empresas |
| `colaborador@demo.genck` | Colaborador | "Meu ponto": registrar o ponto e ver o comprovante |

A senha é a mesma para os dois. Ela é gerada aleatoriamente no seu computador e fica no arquivo `demo\.env.demo`.

No primeiro acesso do administrador, leia o código QR com o aplicativo autenticador e **guarde os códigos de recuperação**.

## Dicas para testar

- **Cartão de ponto:** escolha cada colaborador. A Carla tem atrasos, o Bruno faz horas extras, o Diego às vezes esquece de registrar a saída (há um ajuste já lançado), e o Felipe tem faltas.
- Clique numa marcação para **desconsiderá-la**, ou no **+** para **incluir** uma marcação. Em ambos os casos o motivo é obrigatório, e a marcação original nunca é apagada.
- Tente errar a senha 5 vezes: a conta fica bloqueada por 15 minutos.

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
