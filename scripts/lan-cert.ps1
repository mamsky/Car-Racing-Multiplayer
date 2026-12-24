#Requires -Version 5.1
[CmdletBinding()]
param(
    [Parameter(Mandatory)]
    [string]$LanIp,
    [string]$OpenSsl = 'openssl.exe'
)

$ErrorActionPreference = 'Stop'
$address = $null
if (-not [System.Net.IPAddress]::TryParse($LanIp, [ref]$address) -or
    $address.ToString() -cne $LanIp -or
    $LanIp -notmatch '^(?:10|172\.(?:1[6-9]|2[0-9]|3[01])|192\.168)\.') {
    throw 'LanIp must be a private RFC1918 IPv4 address in dotted decimal notation.'
}

$exe = (Get-Command -Name $OpenSsl -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
function Invoke-OpenSsl {
    & $exe @args
    if ($LASTEXITCODE -ne 0) { throw "OpenSSL $($args[0]) failed (exit $LASTEXITCODE)." }
}

$certs = Join-Path (Split-Path -Parent $PSScriptRoot) 'certs'
$names = 'lan-key.pem', 'rootCA.pem', 'lan.pem'
foreach ($name in $names) {
    $path = Join-Path $certs $name
    if (Test-Path -LiteralPath $path) { throw "Refusing to overwrite $path" }
}

[void][IO.Directory]::CreateDirectory($certs)
$stage = Join-Path $certs ([guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $stage | Out-Null
$caKey = Join-Path $stage 'ca-key.pem'
$root = Join-Path $stage 'rootCA.pem'
$leaf = Join-Path $stage 'lan.pem'
$key = Join-Path $stage 'lan-key.pem'
$options = 'req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256',
    '-noenc', '-sha256', '-config', 'NUL', '-batch', '-quiet'
try {
    try {
        Invoke-OpenSsl @options -days 180 -subj '/CN=TiltRacer LAN Development CA' -keyout $caKey -out $root `
            -addext 'basicConstraints=critical,CA:TRUE,pathlen:0' -addext 'keyUsage=critical,keyCertSign' `
            -addext 'subjectKeyIdentifier=hash'
        Invoke-OpenSsl @options -days 90 -subj "/CN=$LanIp" -CA $root -CAkey $caKey -keyout $key -out $leaf `
            -addext 'basicConstraints=critical,CA:FALSE' -addext 'keyUsage=critical,digitalSignature' `
            -addext 'extendedKeyUsage=serverAuth' -addext "subjectAltName=IP:$LanIp" `
            -addext 'authorityKeyIdentifier=keyid:always'
    } finally {
        [IO.File]::Delete($caKey)
    }

    Invoke-OpenSsl verify -trusted $root -x509_strict -check_ss_sig -purpose sslserver -verify_ip $LanIp $leaf | Out-Null
    $fingerprint = Invoke-OpenSsl x509 -in $root -noout -sha256 -fingerprint
    foreach ($name in $names) {
        [IO.File]::Move((Join-Path $stage $name), (Join-Path $certs $name))
    }
} finally {
    foreach ($name in $names) { [IO.File]::Delete((Join-Path $stage $name)) }
    [IO.Directory]::Delete($stage)
}

Write-Output "Verified TLS server certificate for $LanIp"
foreach ($name in $names) { Write-Output (Join-Path $certs $name) }
Write-Output "rootCA.pem $fingerprint"
