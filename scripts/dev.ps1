# NexSys Development Startup Script (PowerShell)
Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host " Starting NexSys Development Environment " -ForegroundColor Cyan
Write-Host " One Platform. Complete System Control. " -ForegroundColor White
Write-Host "==========================================================" -ForegroundColor Cyan

# Ensure database migrations are run
Write-Host "[1/3] Running database migrations..." -ForegroundColor Yellow
node database/migrate.js

# Start backend in a background process
Write-Host "[2/3] Launching Backend on http://localhost:5000..." -ForegroundColor Yellow
Start-Process -FilePath "npm" -ArgumentList "run dev" -WorkingDirectory "$PSScriptRoot\..\backend"

# Start frontend in current console
Write-Host "[3/3] Launching Frontend on http://localhost:5173..." -ForegroundColor Green
Set-Location "$PSScriptRoot\..\frontend"
npm run dev

