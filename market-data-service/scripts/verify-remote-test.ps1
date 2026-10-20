param(
 [Parameter(Mandatory=$true)][ValidateSet('update','queue','tick','read','tpex')][string]$Mode,
 [Parameter(Mandatory=$true)][string]$Url,
 [string]$Date='2026-10-20',
 [ValidateSet('price','institutional')][string]$Kind='price'
)
$ErrorActionPreference='Stop'
Push-Location (Join-Path $PSScriptRoot '..')
$a=$null; $r=$null; $payload=$null; $ap=[IntPtr]::Zero; $rp=[IntPtr]::Zero
try {
 $a=Read-Host 'New TEST ADMIN_KEY (hidden; never paste a production key)' -AsSecureString
 $r=Read-Host 'New TEST READER_KEY (hidden)' -AsSecureString
 $ap=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($a)
 $rp=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($r)
 $payload=@{admin=[Runtime.InteropServices.Marshal]::PtrToStringBSTR($ap);reader=[Runtime.InteropServices.Marshal]::PtrToStringBSTR($rp)} | ConvertTo-Json -Compress
 $payload | & node (Join-Path $PSScriptRoot 'verify-remote-test.mjs') $Mode $Url $Date $Kind
 if($LASTEXITCODE -ne 0){throw 'Remote verification stopped; do not retry a rate-limited/source-failed request.'}
} finally {
 $payload=$null
 if($ap -ne [IntPtr]::Zero){[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ap)}
 if($rp -ne [IntPtr]::Zero){[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($rp)}
 if($a){$a.Dispose()}; if($r){$r.Dispose()}
 Pop-Location
}
