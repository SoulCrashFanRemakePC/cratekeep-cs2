; Uninstalling takes the startup entry with it. The profile in %APPDATA%\Cratekeep stays, because it holds the trading record.
!macro customUnInstall
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Cratekeep"
!macroend
