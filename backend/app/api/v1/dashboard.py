from uuid import UUID

from fastapi import APIRouter, HTTPException, status

from app.schemas.uploads import ColumnMappingRequest, DashboardResponse
from app.services.dashboard import DashboardProcessingError, build_dashboard
from app.services.inspection import WorkbookInspectionError, extract_sheet_records
from app.services.upload_sessions import upload_sessions


router = APIRouter(tags=["dashboard"])


@router.post("/uploads/{upload_id}/process", response_model=DashboardResponse)
def process_upload(upload_id: UUID, request: ColumnMappingRequest) -> DashboardResponse:
    """Process confirmed column mappings into browser-persisted dashboard data."""

    upload = upload_sessions.get(upload_id)
    if upload is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="The upload session is no longer available. Upload the workbook again.",
        )
    try:
        records = extract_sheet_records(upload.contents, upload.extension, request.sheet_name)
        return build_dashboard(upload_id, records, request)
    except (WorkbookInspectionError, DashboardProcessingError) as error:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(error),
        ) from error
