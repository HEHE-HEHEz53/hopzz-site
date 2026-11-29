$ErrorActionPreference = 'Stop'
# 本地打包 + 上传 + 远端执行 deploy.sh
$root = 'D:\DSH\work\kagae'
$cfg = 'D:\DSH\work\.ssh\config'
$tgz = 'D:\DSH\work\kagae-src.tar.gz'

Write-Host '== 打包 =='
if (Test-Path $tgz) { Remove-Item $tgz -Force }
Push-Location $root
try {
  tar -czf $tgz --exclude='venv' --exclude='data' --exclude='logs' --exclude='backups' --exclude='__pycache__' .
} finally {
  Pop-Location
}
Write-Host ('  ' + [math]::Round((Get-Item $tgz).Length / 1KB, 1) + 'KB')

Write-Host '== 上传 =='
& scp -F $cfg $tgz vps:/root/kagae-src.tar.gz
& scp -F $cfg "$root\deploy.sh" vps:/root/kagae-deploy.sh

Write-Host '== 远端部署 =='
& ssh -F $cfg -o ConnectTimeout=30 vps 'bash /root/kagae-deploy.sh 2>&1 | tail -40'
$code = $LASTEXITCODE
Write-Host "deploy exit=$code"
exit $code
