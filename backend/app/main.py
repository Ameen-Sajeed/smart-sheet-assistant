from fastapi import FastAPI

from app.core.config import settings


app = FastAPI(title=settings.app_name, version=settings.app_version)


@app.get("/health", tags=["health"])
def health_check() -> dict[str, str]:
    """Return a minimal service health response."""
    return {"status": "ok"}
