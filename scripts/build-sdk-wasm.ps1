# 从 Go SDK 源码重新打包 aim-sdk-core.wasm，并同步到前端 public/sdk。
# 用法：
#   pwsh scripts\build-sdk-wasm.ps1
#   pwsh scripts\build-sdk-wasm.ps1 -SdkRepo D:\temp\im\workspace\aim-core-sdk -OutDir D:\temp\aim-web-demo\public\sdk
param(
    [string]$SdkRepo = 'D:\temp\im\workspace\aim-core-sdk',
    [string]$OutDir  = (Join-Path $PSScriptRoot '..\public\sdk'),
    [string]$GoImage = 'golang:1.27-alpine',
    [string]$ModCache = 'D:\temp\im\tools\gomodcache',
    [int]$MemoryMB   = 4096
)

$ErrorActionPreference = 'Stop'

if (-not (Test-Path (Join-Path $SdkRepo 'wasm\cmd\main.go'))) {
    throw "不是 SDK 仓库或缺少 wasm\cmd\main.go: $SdkRepo"
}

$OutDir = (Resolve-Path -LiteralPath $OutDir).Path
$staging = Join-Path $env:TEMP 'aim-wasm-build'
New-Item -ItemType Directory -Force -Path $staging | Out-Null

Write-Host "构建 $SdkRepo -> $(Join-Path $staging 'aim-sdk-core.wasm')"

# 有本地 module 缓存就挂进去，冷启动时省一大截下载时间
$modArgs = @('-e', 'GOMODCACHE=/gomodcache')
if ($ModCache -and (Test-Path -LiteralPath $ModCache)) {
    $modArgs += @('-v', "${ModCache}:/gomodcache")
}

docker run --rm --memory "${MemoryMB}m" `
    -v "${SdkRepo}:/app" `
    -w /app/wasm/cmd `
    -e GOOS=js -e GOARCH=wasm -e CGO_ENABLED=0 `
    -e GOPROXY=https://goproxy.cn,direct -e GOFLAGS=-mod=mod `
    @modArgs `
    $GoImage sh -c 'go build -trimpath -ldflags "-s -w" -o /app/artifacts/wasm-local/aim.wasm main.go'
if ($LASTEXITCODE -ne 0) { throw "wasm 编译失败，退出码 $LASTEXITCODE" }

# wasm 与 wasm_exec.js 必须同一 Go 版本，直接从编译镜像里取
docker run --rm -v "${SdkRepo}:/app" $GoImage sh -c 'cp /usr/local/go/lib/wasm/wasm_exec.js /app/artifacts/wasm-local/wasm_exec.js'
if ($LASTEXITCODE -ne 0) { throw "导出 wasm_exec.js 失败" }

Copy-Item -LiteralPath (Join-Path $SdkRepo 'artifacts\wasm-local\aim.wasm') -Destination (Join-Path $staging 'aim-sdk-core.wasm') -Force
Copy-Item -LiteralPath (Join-Path $SdkRepo 'artifacts\wasm-local\wasm_exec.js') -Destination (Join-Path $staging 'wasm_exec.js') -Force

Copy-Item -LiteralPath (Join-Path $staging 'aim-sdk-core.wasm') -Destination $OutDir -Force
Copy-Item -LiteralPath (Join-Path $staging 'wasm_exec.js') -Destination $OutDir -Force

# SDK 自带的 JS 侧产物（IndexedDB 桥 + 高层门面）一并同步，集成方无需手抄
$jsDir = Join-Path $SdkRepo 'wasm\js'
foreach ($js in @('aim-db-bridge.js', 'aim-sdk.js')) {
    $src = Join-Path $jsDir $js
    if (Test-Path -LiteralPath $src) {
        Copy-Item -LiteralPath $src -Destination (Join-Path $OutDir $js) -Force
    } else {
        Write-Warning "SDK 缺少 $js，跳过同步"
    }
}

Get-ChildItem $OutDir -Filter '*wasm*' | ForEach-Object {
    Write-Host ("已更新 {0}  {1:N2} MB  {2}" -f $_.Name, ($_.Length / 1MB), $_.LastWriteTime)
}
