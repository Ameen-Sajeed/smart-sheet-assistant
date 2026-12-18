from uuid import UUID

from pydantic import BaseModel


class UploadResponse(BaseModel):
    """Metadata returned for a successfully received spreadsheet upload."""

    upload_id: UUID
    original_filename: str
    extension: str
    size_bytes: int
