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


class ColumnMappingRequest(BaseModel):
    sheet_name: str
    mappings: dict[str, str | None]


class ProcessedBill(BaseModel):
    record_id: str
    bill_number: str | None
    bill_date: str | None
    customer_name: str
    phone: str | None
    address: str | None
    total_amount: float | None
    amount_paid: float | None
    source_outstanding: float | None
    outstanding_balance: float
    payment_status: str


class CustomerOutstanding(BaseModel):
    customer_key: str
    customer_name: str
    phone: str | None
    address: str | None
    outstanding_balance: float
    pending_bills: int
    oldest_pending_bill_date: str | None


class DashboardMetrics(BaseModel):
    total_outstanding: float
    pending_bills: int
    customers_with_outstanding: int
    overdue_bills: int | None
    total_billed: float | None
    total_collected: float | None


class DashboardResponse(BaseModel):
    workbook_id: UUID
    metrics: DashboardMetrics
    customers: list[CustomerOutstanding]
    bills: list[ProcessedBill]
