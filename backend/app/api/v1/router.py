from fastapi import APIRouter

from app.api.v1.dashboard import router as dashboard_router
from app.api.v1.status import router as status_router
from app.api.v1.uploads import router as uploads_router


api_router = APIRouter()
api_router.include_router(dashboard_router)
api_router.include_router(status_router)
api_router.include_router(uploads_router)
