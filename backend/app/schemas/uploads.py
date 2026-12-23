from typing import Any
from uuid import UUID

from pydantic import BaseModel


class UploadResponse(BaseModel):
    """Metadata returned for a successfully received spreadsheet upload."""

    upload_id: UUID
    original_filename: str
    extension: str
    size_bytes: int
    inspection: "WorkbookInspection"


class ColumnInspection(BaseModel):
    """A column's detected structure, type, and data-quality details."""

    name: str
    inferred_type: str
    suggested_role: str | None
    missing_values: int
    is_empty: bool
    sample_values: list[Any]


class SheetInspection(BaseModel):
    """Inspection results for a single tabular worksheet."""

    name: str
    header_row: int | None
    row_count: int
    column_count: int
    duplicate_rows: int
    columns: list[ColumnInspection]
    preview_rows: list[dict[str, Any]]


class WorkbookInspection(BaseModel):
    """Workbook structure prepared for column mapping and dashboard generation."""

    sheets: list[SheetInspection]
