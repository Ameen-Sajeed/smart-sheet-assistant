from dataclasses import dataclass
from threading import Lock
from uuid import UUID

from app.schemas.uploads import WorkbookInspection


@dataclass(frozen=True)
class UploadedWorkbook:
    contents: bytes
    extension: str
    inspection: WorkbookInspection


class UploadSessionStore:
    """Short-lived in-memory upload storage for the immediate processing workflow."""

    def __init__(self) -> None:
        self._sessions: dict[UUID, UploadedWorkbook] = {}
        self._lock = Lock()

    def save(self, upload_id: UUID, workbook: UploadedWorkbook) -> None:
        with self._lock:
            self._sessions[upload_id] = workbook

    def get(self, upload_id: UUID) -> UploadedWorkbook | None:
        with self._lock:
            return self._sessions.get(upload_id)


upload_sessions = UploadSessionStore()
