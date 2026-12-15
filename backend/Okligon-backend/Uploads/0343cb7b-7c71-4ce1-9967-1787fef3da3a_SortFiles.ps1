$path = "$env:USERPROFILE\Downloads"

# Meglévő és egyedi csoportosítási szabályok
$rules = @{
    ".pdf"  = "PDF (.pdf)"
    ".txt"  = "Text (.txt)"
    ".csv"  = "Excel (.xlsx)"
    ".xlsx" = "Excel (.xlsx)"
    ".docx" = "Documents (.docx)"
    ".pptx" = "Presentation (.pptx)"
    ".zip"  = "(.zip, .rar)"
    ".rar"  = "(.zip, .rar)"
    ".7z"   = "(.zip, .rar)"
    ".mp4"  = "Videos, sounds (.mov, MP3, MP4)"
    ".mp3"  = "Videos, sounds (.mov, MP3, MP4)"
    ".mov"  = "Videos, sounds (.mov, MP3, MP4)"
    ".wav"  = "Videos, sounds (.mov, MP3, MP4)"

    ".png"  = "Images (.png, .jpg, .svg, .psd)"
    ".jpg"  = "Images (.png, .jpg, .svg, .psd)"
    ".jpeg" = "Images (.png, .jpg, .svg, .psd)"
    ".jfif" = "Images (.png, .jpg, .svg, .psd)"
    ".svg"  = "Images (.png, .jpg, .svg, .psd)"
    ".psd"  = "Images (.png, .jpg, .svg, .psd)"
    ".gif"  = "Images (.png, .jpg, .svg, .psd)"
    ".webp" = "Images (.png, .jpg, .svg, .psd)"

    ".cs"   = "Code & Databases (.cs, .sql, .md)"
    ".sql"  = "Code & Databases (.cs, .sql, .md)"
    ".md"   = "Code & Databases (.cs, .sql, .md)"
    ".html" = "Code & Databases (.cs, .sql, .md)"
    ".css"  = "Code & Databases (.cs, .sql, .md)"
    ".js"   = "Code & Databases (.cs, .sql, .md)"
    ".json" = "Code & Databases (.cs, .sql, .md)"

    ".exe"  = "Installers (.exe, .msi)"
    ".msi"  = "Installers (.exe, .msi)"

    ".iso"  = "Disk Images (.iso)"
}

Get-ChildItem -Path $path -File | ForEach-Object {
    # Saját magát ne helyezze át
    if ($_.Name -eq "SortFiles.ps1") { return }

    $ext = $_.Extension.ToLower()
    
    # Ha nincs kiterjesztése a fájlnak, hagyja békén
    if ([string]::IsNullOrWhiteSpace($ext)) { return }

    if ($rules.ContainsKey($ext)) {
        $destFolder = $rules[$ext]
    } else {
        # Ha nincs a fenti listában, automatikusan csinál neki egy mappát a kiterjesztéséből (pl. "TORRENT (.torrent)")
        $cleanExt = $ext.TrimStart('.').ToUpper()
        $destFolder = "$cleanExt ($ext)"
    }

    $dest = Join-Path $path $destFolder
    
    # Ha még nem létezik a mappa, létrehozza
    if (!(Test-Path $dest)) { 
        New-Item -ItemType Directory -Path $dest | Out-Null 
    }
    
    Move-Item $_.FullName -Destination $dest -Force
}