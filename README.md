# Twiggy Genie
Phase 1: React + FastAPI + PostgreSQL, seeded with the challenge dataset.

## Setup (Windows PowerShell, once)
    winget install Python.Python.3.13 OpenJS.NodeJS.LTS PostgreSQL.PostgreSQL.17
Skip anything already installed. Remember the postgres password, then reopen PowerShell.

    cd twiggy-genie
    & "C:\Program Files\PostgreSQL\17\bin\createdb.exe" -U postgres twiggy_genie
    Copy-Item .env.example .env
    notepad .env        # put your password in DATABASE_URL (write @ as %40, # as %23)
    cd backend
    py -3.13 -m venv .venv
    .\.venv\Scripts\python -m pip install -r requirements.txt
    .\.venv\Scripts\python -m alembic upgrade head
    .\.venv\Scripts\python -m app.seed

## Run
Terminal 1, in `backend`:

    .\.venv\Scripts\python -m uvicorn app.main:app --reload --port 8000

Terminal 2, in `frontend`:

    npm.cmd install
    npm.cmd run dev

Open http://localhost:5173. Stop either one with Ctrl+C.

## Test (in `backend`)
    .\.venv\Scripts\python -m pytest -q
