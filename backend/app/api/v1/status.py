from fastapi import APIRouter


router = APIRouter(tags=["status"])


@router.get("/status")
def get_status() -> dict[str, str]:
    """Return the API operational status."""
    return {"status": "operational"}
