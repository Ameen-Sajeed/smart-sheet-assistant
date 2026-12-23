from datetime import date, datetime
from io import BytesIO
from numbers import Number
import re
from typing import Any

import pandas as pd

from app.schemas.uploads import ColumnInspection, SheetInspection, WorkbookInspection


class WorkbookInspectionError(Exception):
    """Raised when a supported spreadsheet cannot be read safely."""


HEADER_SCAN_LIMIT = 50
PREVIEW_ROW_LIMIT = 5
COLUMN_SAMPLE_LIMIT = 3
DATE_PARSE_THRESHOLD = 0.8
NUMBER_THRESHOLD = 0.8
AMOUNT_KEYWORDS = {
    "amount",
    "balance",
    "cost",
    "expense",
    "paid",
    "payment",
    "price",
    "revenue",
    "sales",
    "total",
    "value",
}
ROLE_KEYWORDS = {
    "date": {"date", "day", "month", "year", "time"},
    "identifier": {"bill", "code", "id", "invoice", "number", "no", "order", "reference"},
    "customer": {"client", "customer", "employee", "supplier", "vendor"},
    "phone": {"contact", "mobile", "phone", "telephone"},
    "category": {"category", "class", "group", "status", "type"},
    "description": {"description", "details", "item", "name", "notes", "product"},
    "amount": AMOUNT_KEYWORDS,
}


def is_missing(value: Any) -> bool:
    """Return whether a cell should be treated as missing without changing it."""

    if value is None:
        return True
    if isinstance(value, str):
        return not value.strip()
    return bool(pd.isna(value))


def display_value(value: Any) -> Any:
    """Convert a cell to JSON-safe preview data without transforming the source file."""

    if is_missing(value):
        return None
    if isinstance(value, (datetime, date, pd.Timestamp)):
        return value.isoformat()
    if isinstance(value, Number) and not isinstance(value, bool):
        return float(value) if isinstance(value, float) else int(value)
    return str(value)


def normalize_header(value: Any, position: int) -> str:
    """Return a unique, stable display header for an extracted column."""

    text = str(value).strip() if not is_missing(value) else ""
    return text or f"Column {position + 1}"


def header_tokens(header: str) -> set[str]:
    spaced_header = re.sub(r"(?<=[a-z])(?=[A-Z])", " ", header)
    return set(re.findall(r"[a-z0-9]+", spaced_header.lower()))


def suggest_role(header: str) -> str | None:
    """Map generic header keywords to a broad business role."""

    tokens = header_tokens(header)
    for role, keywords in ROLE_KEYWORDS.items():
        if tokens & keywords:
            return role
    return None


def count_populated(values: list[Any]) -> int:
    return sum(not is_missing(value) for value in values)


def find_header_row(frame: pd.DataFrame) -> int | None:
    """Score early rows to find a compact, text-heavy header above tabular records."""

    best_row: int | None = None
    best_score = 0.0
    row_limit = min(len(frame), HEADER_SCAN_LIMIT)

    for row_index in range(row_limit):
        values = frame.iloc[row_index].tolist()
        populated = [value for value in values if not is_missing(value)]
        if len(populated) < 2:
            continue

        text_count = sum(isinstance(value, str) for value in populated)
        unique_count = len({str(value).strip().lower() for value in populated})
        candidate_columns = [
            index for index, value in enumerate(values) if not is_missing(value)
        ]
        following_rows = frame.iloc[row_index + 1 : row_index + 21, candidate_columns]
        record_count = sum(
            count_populated(row.tolist()) >= max(2, len(candidate_columns) // 2)
            for _, row in following_rows.iterrows()
        )
        score = (len(populated) * 3) + text_count + unique_count + (record_count * 2)

        if score > best_score:
            best_row = row_index
            best_score = score

    return best_row


def read_workbook(contents: bytes, extension: str) -> dict[str, pd.DataFrame]:
    """Read supported spreadsheet contents into unmodified, headerless tables."""

    source = BytesIO(contents)
    try:
        if extension == ".csv":
            return {
                "CSV": pd.read_csv(
                    source,
                    header=None,
                    dtype=object,
                    keep_default_na=False,
                    on_bad_lines="error",
                )
            }

        return pd.read_excel(source, sheet_name=None, header=None, dtype=object)
    except Exception as error:
        raise WorkbookInspectionError(
            "The spreadsheet could not be read. Check that it is a valid spreadsheet file."
        ) from error


def infer_type(values: list[Any], role: str | None) -> str:
    """Infer a broad display type from the observed non-empty cell values."""

    if not values:
        return "empty"
    if role in {"identifier", "phone"}:
        return "text"
    if all(isinstance(value, (datetime, date, pd.Timestamp)) for value in values):
        return "date"

    numeric_count = sum(
        isinstance(value, Number) and not isinstance(value, bool) for value in values
    )
    if numeric_count / len(values) >= NUMBER_THRESHOLD:
        return "currency" if role == "amount" else "number"

    strings = [str(value).strip() for value in values]
    parsed_dates = pd.to_datetime(strings, errors="coerce", format="mixed")
    if parsed_dates.notna().sum() / len(strings) >= DATE_PARSE_THRESHOLD:
        return "date"
    return "text"


def inspect_sheet(name: str, frame: pd.DataFrame) -> SheetInspection:
    """Extract a generic table preview and quality profile from a worksheet."""

    header_index = find_header_row(frame)
    if header_index is None:
        return SheetInspection(
            name=name,
            header_row=None,
            row_count=0,
            column_count=0,
            duplicate_rows=0,
            columns=[],
            preview_rows=[],
        )

    raw_headers = frame.iloc[header_index].tolist()
    selected_indices = [
        index for index, value in enumerate(raw_headers) if not is_missing(value)
    ]
    headers: list[str] = []
    seen_headers: dict[str, int] = {}
    for index in selected_indices:
        base_header = normalize_header(raw_headers[index], index)
        seen_headers[base_header] = seen_headers.get(base_header, 0) + 1
        suffix = seen_headers[base_header]
        headers.append(base_header if suffix == 1 else f"{base_header} ({suffix})")

    records: list[list[Any]] = []
    for _, row in frame.iloc[header_index + 1 :, selected_indices].iterrows():
        values = row.tolist()
        if count_populated(values) >= max(2, len(headers) // 2):
            records.append(values)

    data_frame = pd.DataFrame(records, columns=headers)
    columns: list[ColumnInspection] = []
    for header in headers:
        values = data_frame[header].tolist() if header in data_frame else []
        observed_values = [value for value in values if not is_missing(value)]
        role = suggest_role(header)
        columns.append(
            ColumnInspection(
                name=header,
                inferred_type=infer_type(observed_values, role),
                suggested_role=role,
                missing_values=len(values) - len(observed_values),
                is_empty=not observed_values,
                sample_values=[display_value(value) for value in observed_values[:COLUMN_SAMPLE_LIMIT]],
            )
        )

    preview_rows = [
        {header: display_value(value) for header, value in zip(headers, row)}
        for row in records[:PREVIEW_ROW_LIMIT]
    ]

    return SheetInspection(
        name=name,
        header_row=header_index + 1,
        row_count=len(records),
        column_count=len(headers),
        duplicate_rows=int(data_frame.duplicated().sum()) if not data_frame.empty else 0,
        columns=columns,
        preview_rows=preview_rows,
    )


def inspect_workbook(contents: bytes, extension: str) -> WorkbookInspection:
    """Read a workbook in memory and return generic inspection results."""

    workbook = read_workbook(contents, extension)
    return WorkbookInspection(
        sheets=[inspect_sheet(name, frame) for name, frame in workbook.items()]
    )


def extract_sheet_records(
    contents: bytes, extension: str, sheet_name: str
) -> list[dict[str, Any]]:
    """Return original values from a detected table without altering the source workbook."""

    workbook = read_workbook(contents, extension)
    frame = workbook.get(sheet_name)
    if frame is None:
        raise WorkbookInspectionError("The selected worksheet is no longer available.")

    header_index = find_header_row(frame)
    if header_index is None:
        raise WorkbookInspectionError("A tabular header could not be detected in this worksheet.")

    raw_headers = frame.iloc[header_index].tolist()
    selected_indices = [
        index for index, value in enumerate(raw_headers) if not is_missing(value)
    ]
    headers: list[str] = []
    seen_headers: dict[str, int] = {}
    for index in selected_indices:
        header = normalize_header(raw_headers[index], index)
        seen_headers[header] = seen_headers.get(header, 0) + 1
        headers.append(header if seen_headers[header] == 1 else f"{header} ({seen_headers[header]})")

    records: list[dict[str, Any]] = []
    for _, row in frame.iloc[header_index + 1 :, selected_indices].iterrows():
        values = row.tolist()
        if count_populated(values) >= max(2, len(headers) // 2):
            records.append(dict(zip(headers, values)))
    return records
