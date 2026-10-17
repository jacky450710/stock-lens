# PowerShell 5.1 / 7: local preparation only. No execution-policy/auth changes.
[CmdletBinding(PositionalBinding = $false)]
param(
    [Parameter(Mandatory = $true)]
    [ValidateSet('test')]
    [string]$Environment
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
try {
    $Node = (Get-Command node -CommandType Application -ErrorAction Stop).Source
    $Script = Join-Path $PSScriptRoot 'prepare-test-deployment.mjs'
    & $Node $Script --env $Environment
    exit $LASTEXITCODE
} catch {
    Write-Error 'OFFLINE_PREPARATION_FAILED'
    exit 2
}
