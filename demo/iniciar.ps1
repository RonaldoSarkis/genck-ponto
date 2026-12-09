# Inicia a demo local do Genck Ponto no Windows.
# Uso (no PowerShell, dentro da pasta do projeto):  .\demo\iniciar.ps1
# Na primeira vez gera senhas e chaves aleatórias em demo\.env.demo (arquivo só seu, fora do Git).
$ErrorActionPreference = 'Stop'
Set-Location -Path $PSScriptRoot

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
  Write-Host 'Docker não encontrado. Instale o Docker Desktop: https://www.docker.com/products/docker-desktop/' -ForegroundColor Red
  exit 1
}
docker info *> $null
if ($LASTEXITCODE -ne 0) {
  Write-Host 'O Docker Desktop não está em execução. Abra o Docker Desktop e tente de novo.' -ForegroundColor Red
  exit 1
}

function Novo-Segredo([int]$bytes) {
  $b = New-Object byte[] $bytes
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b)
  return [Convert]::ToBase64String($b)
}
function Nova-Senha {
  # 18 caracteres sem símbolos ambíguos, gerados com gerador criptográfico
  $alfabeto = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789'
  $b = New-Object byte[] 18
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b)
  return -join ($b | ForEach-Object { $alfabeto[$_ % $alfabeto.Length] })
}

$arquivo = Join-Path $PSScriptRoot '.env.demo'
if (-not (Test-Path $arquivo)) {
  $conteudo = @(
    "DEMO_SENHA_BANCO=$(Nova-Senha)"
    "DEMO_JWT_SECRET=$(Novo-Segredo 48)"
    "DEMO_CHAVE_DADOS=$(Novo-Segredo 32)"
    "DEMO_SENHA_USUARIOS=$(Nova-Senha)"
  ) -join "`n"
  Set-Content -Path $arquivo -Value $conteudo -Encoding ascii -NoNewline
  # Arquivo legível só pelo seu usuário do Windows
  icacls $arquivo /inheritance:r /grant:r "$($env:USERNAME):(R,W)" *> $null
  Write-Host 'Senhas e chaves da demo geradas em demo\.env.demo' -ForegroundColor Green
}

Write-Host 'Montando e iniciando a demo (a primeira vez leva alguns minutos)...' -ForegroundColor Cyan
docker compose --env-file $arquivo up -d --build
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host 'Aguardando o sistema ficar pronto...'
for ($i = 0; $i -lt 90; $i++) {
  try {
    Invoke-WebRequest -Uri 'http://localhost:8080/api/auth/me' -UseBasicParsing -TimeoutSec 2 *> $null
  } catch {
    if ($_.Exception.Response -and [int]$_.Exception.Response.StatusCode -eq 401) { break }
  }
  Start-Sleep -Seconds 2
}

$senha = (Get-Content $arquivo | Where-Object { $_ -like 'DEMO_SENHA_USUARIOS=*' }) -replace 'DEMO_SENHA_USUARIOS=', ''
Write-Host ''
Write-Host '=============================================' -ForegroundColor Green
Write-Host ' Genck Ponto (demo) pronto em http://localhost:8080' -ForegroundColor Green
Write-Host ' Caixa de e-mail de teste:      http://localhost:8025'
Write-Host '=============================================' -ForegroundColor Green
Write-Host ' Administrador: admin@demo.genck'
Write-Host ' Colaborador:   colaborador@demo.genck'
Write-Host " Senha (as duas): $senha"
Write-Host ' No 1o acesso do administrador, ative a verificação em duas etapas'
Write-Host ' com o Google Authenticator ou Microsoft Authenticator.'
Write-Host ''
Write-Host ' Para parar:  .\demo\parar.ps1'
Start-Process 'http://localhost:8080'
