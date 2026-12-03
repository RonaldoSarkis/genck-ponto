# Para a demo. Os dados ficam guardados para a próxima vez.
# Para apagar tudo e recomeçar do zero:  .\demo\parar.ps1 -ApagarDados
param([switch]$ApagarDados)
Set-Location -Path $PSScriptRoot
$arquivo = Join-Path $PSScriptRoot '.env.demo'
if ($ApagarDados) {
  docker compose --env-file $arquivo down -v
  Write-Host 'Demo parada e dados apagados. Na próxima inicialização os dados de exemplo serão recriados.'
} else {
  docker compose --env-file $arquivo down
  Write-Host 'Demo parada. Os dados continuam guardados.'
}
