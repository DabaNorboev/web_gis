[CmdletBinding()]
param(
    [string]$Database = 'web_gis',
    [ValidatePattern('^[a-f0-9]{64}$')][string]$Sha256,
    [switch]$Check,
    [switch]$TestOnly,
    [string]$Stops = 'data/bootstrap/stops.csv',
    [string]$Image = 'web-gis-osm-etl:ci'
)

$ErrorActionPreference = 'Stop'
Push-Location (Split-Path $PSScriptRoot -Parent)
try {
    if (!$Sha256) {
        $Sha256 = docker compose exec -T php php artisan osm:fetch
        if ($LASTEXITCODE -or $Sha256 -cnotmatch '^[a-f0-9]{64}$') {
            throw "OSM download failed. $Sha256"
        }
    }
    Write-Host "OSM SHA-256 $Sha256"
    $root = "data/osm/$Sha256"
    if (!(Test-Path -LiteralPath "$root.osm.pbf" -PathType Leaf)) { throw 'Missing PBF' }
    New-Item -ItemType Directory -Path $root -Force | Out-Null
    foreach ($name in 'grocery','pharmacy','parks') {
        if (Test-Path -LiteralPath "$root/$name/manifest.json") { continue }
        $existing = docker image ls --quiet $Image
        if ($LASTEXITCODE) { throw 'Cannot list ETL images' }
        if (!$existing) {
            docker build -t $Image docker/etl
            if ($LASTEXITCODE) { throw 'Cannot build ETL image' }
        }
        Write-Host "Preparing $name"
        $stage = "$root/$name-$([guid]::NewGuid().ToString('N'))"
        $mounts = @('-v', "$PWD/scripts:/work/scripts:ro", '-v', "$PWD/resources/gis:/work/resources/gis:ro",
            '-v', "$PWD/data/osm:/work/data/osm")
        docker run --rm --network none --user 1000:1000 @mounts $Image python "scripts/prepare-osm-$name.py" "$root.osm.pbf" resources/gis/krasnoyarsk-boundary.geojson $stage --expected-pbf-sha256 $Sha256 --source-url https://download.openstreetmap.fr/extracts/russia/siberian_federal_district/krasnoyarsk_krai.osm.pbf | Out-Null
        if ($LASTEXITCODE) { throw "Preparation failed for $name" }
        Rename-Item -LiteralPath $stage -NewName $name
    }
    if ($TestOnly) {
        if ($Stops -notmatch '^data/[a-zA-Z0-9_/-]+\.csv$' -or
            (Get-FileHash -LiteralPath $Stops -Algorithm SHA256).Hash -ne '7ef6db18c365078c9db8e8b5fdeffb7e654e9249012d8aa35d6d6e2900a12e2c') {
            throw 'Expected the official 20250531T1612 stops.csv under data/'
        }
        $inputs = @('-e', 'A8_BOUNDARY_FILE=resources/gis/krasnoyarsk-boundary.geojson',
            '-e', "A8_GROCERY_FILE=$root/grocery/grocery.json", '-e', "A8_PHARMACY_FILE=$root/pharmacy/pharmacy.json",
            '-e', "A8_PARK_FILE=$root/parks/park.json", '-e', "A8_OFFICIAL_STOPS_FILE=$Stops", '-e', "A8_OSM_SHA256=$Sha256")
        docker compose exec -T @inputs php php vendor/bin/phpunit --configuration=phpunit.postgis.xml --display-skipped
        if ($LASTEXITCODE) { throw 'PostGIS tests failed' }
        return
    }
    $options = @("--database=$Database")
    if ($Check) { $options += '--check' }
    docker compose exec -T php php artisan osm:refresh $Sha256 @options
    if ($LASTEXITCODE) { throw 'OSM import failed' }
} finally {
    Pop-Location
}
