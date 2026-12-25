# Installs the Windows build as a person would, uses it, installs it again over itself, and removes it.
param([Parameter(Mandatory)][string]$Installer, [Parameter(Mandatory)][string]$Pictures)
$ErrorActionPreference = 'Stop'
function Need($what, $true_) { if (-not $true_) { throw "Failed: $what" } else { Write-Host "ok  $what" } }
function Install { $p = Start-Process -FilePath $Installer -ArgumentList '/S' -PassThru -Wait; Need 'the installer finished' ($p.ExitCode -eq 0) }
$run = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
$profileFolder = Join-Path $env:APPDATA 'Cratekeep'

Install
$program = (Get-ChildItem "$env:LOCALAPPDATA\Programs" -Recurse -Filter Cratekeep.exe | Select-Object -First 1).FullName
Need "installed for this person only, at $program" ($null -ne $program)
Need 'it is in the Start menu' (Test-Path "$env:APPDATA\Microsoft\Windows\Start Menu\Programs\Cratekeep.lnk")
Need 'it is on the desktop' (Test-Path (Join-Path ([Environment]::GetFolderPath('Desktop')) 'Cratekeep.lnk'))
Need 'the program carries its name' ((Get-Item $program).VersionInfo.ProductName -eq 'Cratekeep')

node "$PSScriptRoot\try-packaged.mjs" $program $Pictures
Need 'a walk through every page' ($LASTEXITCODE -eq 0)
Need 'the startup entry is there' ($null -ne (Get-ItemProperty $run -Name Cratekeep -ErrorAction SilentlyContinue))

# Opened from its shortcut, with its own profile, and photographed with the frame Windows draws.
Start-Process $program
Start-Sleep -Seconds 25
Need 'it keeps its profile in %APPDATA%\Cratekeep' (Test-Path (Join-Path $profileFolder 'trading.sqlite'))
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$screen = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$bitmap = New-Object System.Drawing.Bitmap $screen.Width, $screen.Height
[System.Drawing.Graphics]::FromImage($bitmap).CopyFromScreen($screen.Location, [System.Drawing.Point]::Empty, $screen.Size)
$bitmap.Save((Join-Path $Pictures 'desktop.png'))
Install
Need 'a newer copy goes over a running one' (Test-Path $program)
Need 'the profile is still there' (Test-Path (Join-Path $profileFolder 'trading.sqlite'))

Get-Process Cratekeep -ErrorAction SilentlyContinue | Stop-Process -Force
$uninstaller = Get-ChildItem (Split-Path $program) -Filter 'Uninstall*.exe' | Select-Object -First 1
Start-Process -FilePath $uninstaller.FullName -ArgumentList '/S' -Wait
for ($i = 0; $i -lt 30 -and (Test-Path $program); $i++) { Start-Sleep -Seconds 1 }
Need 'uninstalling removes the program' (-not (Test-Path $program))
Need 'and the startup entry' ($null -eq (Get-ItemProperty $run -Name Cratekeep -ErrorAction SilentlyContinue))
Need 'and leaves the trading record' (Test-Path (Join-Path $profileFolder 'trading.sqlite'))
