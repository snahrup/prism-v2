# Install Mission Control as a Windows Task Scheduler service
# Run this script once from an elevated PowerShell prompt:
#   powershell -ExecutionPolicy Bypass -File install-mc-service.ps1

$taskName = "MissionControlService"
$taskDescription = "Mission Control - Agent Ecosystem Dashboard (port 3795)"
$nodeExe = (Get-Command node).Source
$serverScript = "C:\Users\snahrup\CascadeProjects\prism-v2\mission-control-server.js"
$workingDir = "C:\Users\snahrup\CascadeProjects\prism-v2"

# Remove existing task if present
Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue

# Create the action — run node mission-control-server.js
$action = New-ScheduledTaskAction `
    -Execute $nodeExe `
    -Argument $serverScript `
    -WorkingDirectory $workingDir

# Trigger: at logon
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME

# Settings: restart on failure, don't stop on idle, run indefinitely
$settings = New-ScheduledTaskSettingsSet `
    -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries `
    -StartWhenAvailable `
    -RestartCount 3 `
    -RestartInterval (New-TimeSpan -Minutes 1) `
    -ExecutionTimeLimit (New-TimeSpan -Days 365)

# Register the task
Register-ScheduledTask `
    -TaskName $taskName `
    -Description $taskDescription `
    -Action $action `
    -Trigger $trigger `
    -Settings $settings `
    -RunLevel Highest

Write-Host ""
Write-Host "  Mission Control service installed!" -ForegroundColor Green
Write-Host "  Task name: $taskName"
Write-Host "  Will auto-start at logon"
Write-Host "  To check: Get-ScheduledTask -TaskName $taskName"
Write-Host "  To remove: Unregister-ScheduledTask -TaskName $taskName"
Write-Host ""
