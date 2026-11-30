# 워치리스트·펌핑 분석을 최신 종가로 갱신하고, 바뀐 결과(src/data)만 커밋해서 올린다.
# push 되면 Vercel이 자동으로 다시 배포한다.
#   수동 실행:  powershell -File scripts\daily-update.ps1
# 일봉은 UTC 00:00(한국 09:00)에 마감되므로 그 이후에 돌린다.
$ErrorActionPreference = "Stop"
Set-Location (Split-Path $PSScriptRoot -Parent)

npm run pumps:update
if ($LASTEXITCODE -ne 0) { throw "pumps:update 실패" }

git add src/data
git diff --cached --quiet
if ($LASTEXITCODE -eq 0) {
  "변경 없음"
  exit 0
}
git commit -m "data: 워치리스트 갱신 $(Get-Date -Format yyyy-MM-dd)"
git push
