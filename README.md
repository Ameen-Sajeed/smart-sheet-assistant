# Smart Sheet Assistant

Smart Sheet Assistant is an Excel-to-business-intelligence platform for small and medium-sized businesses. This repository currently contains the independently runnable frontend and backend foundations only.

## Project layout

- `frontend/`: Next.js, TypeScript, Tailwind CSS, and shadcn/ui.
- `backend/`: FastAPI and Pydantic application.

## Prerequisites

- Node.js 20.9 or later and npm.
- Python 3.13 (the local virtual environment is created with `python3`).

## Run the frontend

```bash
cd frontend
cp .env.example .env.local
npm run dev
```

The frontend is available at `http://localhost:3000`.

## Run the backend

```bash
cd backend
.venv/bin/uvicorn app.main:app --reload
```

The API is available at `http://127.0.0.1:8000`, and `GET /health` returns the service health response.

## Dependency management

Frontend dependencies are managed with npm in `frontend/package.json`. Backend runtime dependencies are declared in `backend/requirements.txt` and installed into `backend/.venv`.

Deferred infrastructure (database, queues, spreadsheet processing, and AI integrations) is intentionally not included yet.
