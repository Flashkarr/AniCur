# Import anime from AniList into the local AnimeWiki API (Windows PowerShell 5.1+).
# Prerequisites: backend running, PostgreSQL running, Admin-role JWT token.
# Example: .\Import-PopularAnime.ps1 -Count 100
# Optional: .\Import-PopularAnime.ps1 -Count 500 -ApiUrl http://localhost:5080
# The script never writes the JWT token to disk.

param(
    [ValidateRange(1, 500)]
    [int]$Count = 100,

    [string]$ApiUrl = 'http://localhost:5080',

    [ValidateRange(3, 30)]
    [int]$DelaySeconds = 3
)

$ErrorActionPreference = 'Stop'
$apiBase = $ApiUrl.TrimEnd('/')

function Get-HttpStatusCode {
    param([System.Management.Automation.ErrorRecord]$Failure)
    if ($null -ne $Failure.Exception.Response) {
        try { return [int]$Failure.Exception.Response.StatusCode } catch { }
    }
    return 0
}

function Invoke-AniListPage {
    param([int]$PageNumber)

    $query = @'
query ($page: Int!, $perPage: Int!) {
  Page(page: $page, perPage: $perPage) {
    pageInfo { hasNextPage }
    media(type: ANIME, sort: POPULARITY_DESC, isAdult: false) {
      id
      title { romaji }
    }
  }
}
'@
    $body = @{
        query = $query
        variables = @{ page = $PageNumber; perPage = 50 }
    } | ConvertTo-Json -Depth 5

    for ($attempt = 1; $attempt -le 3; $attempt++) {
        try {
            $result = Invoke-RestMethod -Method Post `
                -Uri 'https://graphql.anilist.co' `
                -ContentType 'application/json' `
                -Body $body -TimeoutSec 45

            if ($result.errors) {
                throw ('AniList GraphQL: ' + ($result.errors | ConvertTo-Json -Compress -Depth 4))
            }
            return $result.data.Page
        }
        catch {
            if ($attempt -eq 3) { throw }
            $status = Get-HttpStatusCode $_
            $seconds = if ($status -eq 429 -or $_.Exception.Message -match '429') { 65 } else { 15 }
            Write-Warning "AniList page $PageNumber failed; retry in $seconds sec (attempt $attempt/3)."
            Start-Sleep -Seconds $seconds
        }
    }
}

Write-Host 'Paste the JWT token from POST /api/auth/login (without Bearer).' -ForegroundColor Cyan
$secureToken = Read-Host 'Admin JWT' -AsSecureString
$tokenPtr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureToken)
try {
    $token = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($tokenPtr)
}
finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($tokenPtr)
    $secureToken.Dispose()
}

if ([string]::IsNullOrWhiteSpace($token)) {
    throw 'JWT token is empty.'
}

$headers = @{ Authorization = "Bearer $token" }
$token = $null

try {
    $user = Invoke-RestMethod -Method Get -Uri "$apiBase/api/auth/me" `
        -Headers $headers -TimeoutSec 15
}
catch {
    throw "Cannot log in to $apiBase. Start the backend and provide a fresh JWT from /api/auth/login. $($_.Exception.Message)"
}

if ($user.role -ne 'Admin') {
    throw 'This user is not an Admin. Set Users.Role = Admin, log in again, and use the new JWT.'
}

Write-Host "Connected as $($user.username). Loading top $Count anime..." -ForegroundColor Green
$ids = New-Object 'System.Collections.Generic.List[int]'
$seen = New-Object 'System.Collections.Generic.HashSet[int]'
$pageNumber = 1

while ($ids.Count -lt $Count) {
    $page = Invoke-AniListPage -PageNumber $pageNumber
    if ($null -eq $page -or $null -eq $page.media -or $page.media.Count -eq 0) { break }

    foreach ($anime in $page.media) {
        $id = [int]$anime.id
        if ($seen.Add($id)) { $ids.Add($id) }
        if ($ids.Count -ge $Count) { break }
    }

    if (-not $page.pageInfo.hasNextPage) { break }
    $pageNumber++
    Start-Sleep -Seconds $DelaySeconds
}

Write-Host "Found $($ids.Count) anime. Import begins (about $DelaySeconds sec between requests)." -ForegroundColor Cyan
$imported = 0
$failed = New-Object 'System.Collections.Generic.List[int]'

for ($index = 0; $index -lt $ids.Count; $index++) {
    $aniListId = $ids[$index]

    for ($attempt = 1; $attempt -le 3; $attempt++) {
        try {
            $item = Invoke-RestMethod -Method Post `
                -Uri "$apiBase/api/import/anilist/$aniListId" `
                -Headers $headers -TimeoutSec 90
            $imported++
            Write-Host "[$($index + 1)/$($ids.Count)] OK: $($item.title) (AniList $aniListId)" -ForegroundColor Green
            break
        }
        catch {
            $status = Get-HttpStatusCode $_
            if ($status -eq 401 -or $status -eq 403) {
                throw 'Authorization failed during import. Admin JWT expired or lacks Admin role.'
            }

            if ($attempt -eq 3) {
                $failed.Add($aniListId)
                Write-Warning "[$($index + 1)/$($ids.Count)] Failed AniList ID ${aniListId}: $($_.Exception.Message)"
            }
            else {
                # The backend may wrap AniList HTTP 429 as HTTP 400.
                $seconds = if ($status -eq 429 -or $_.Exception.Message -match '429') { 65 } else { 15 }
                Write-Warning "Retry AniList $aniListId in $seconds sec ($attempt/3)."
                Start-Sleep -Seconds $seconds
            }
        }
    }

    $percentage = [int](100 * ($index + 1) / $ids.Count)
    Write-Progress -Activity 'Importing anime into PostgreSQL' `
        -Status "$($index + 1) / $($ids.Count)" -PercentComplete $percentage
    if ($index -lt $ids.Count - 1) { Start-Sleep -Seconds $DelaySeconds }
}

Write-Progress -Activity 'Importing anime into PostgreSQL' -Completed
Write-Host "Done. Imported or updated: $imported. Failed: $($failed.Count)." -ForegroundColor Cyan
if ($failed.Count -gt 0) {
    Write-Warning ('Failed AniList IDs: ' + ($failed -join ', '))
    Write-Host 'You can run the script again; existing anime will be updated, not duplicated.'
}
Write-Host "Verify: $apiBase/api/anime?page=1&pageSize=20"
