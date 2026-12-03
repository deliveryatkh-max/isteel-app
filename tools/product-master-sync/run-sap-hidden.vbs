' Starts the SAP file sync (MB51 / MB52 / EWM) without a window (used by Task Scheduler).
Set sh = CreateObject("WScript.Shell")
ps = Replace(WScript.ScriptFullName, "run-sap-hidden.vbs", "sync-sap-files.ps1")
sh.Run "powershell.exe -NoProfile -ExecutionPolicy Bypass -File """ & ps & """", 0, False
