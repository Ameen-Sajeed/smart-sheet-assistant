from datetime import date, datetime
from hashlib import sha256
from numbers import Number
from typing import Any
from uuid import UUID

import pandas as pd

from app.schemas.uploads import (
    ColumnMappingRequest,
    CustomerOutstanding,
    DashboardMetrics,
    DashboardResponse,
    ProcessedBill,
)
from app.services.inspection import is_missing


REQUIRED_MAPPING_ROLES = {"customer"}
NUMERIC_ROLES = {"total_amount", "amount_paid", "outstanding_balance"}


class DashboardProcessingError(Exception):
    """Raised for invalid mappings or data that cannot form a safe dashboard."""


def get_mapping_column(mappings: dict[str, str | None], role: str) -> str | None:
    matches = [column for column, mapped_role in mappings.items() if mapped_role == role]
    if len(matches) > 1:
        raise DashboardProcessingError(f"Map only one column to {role.replace('_', ' ')}.")
    return matches[0] if matches else None


def validate_mappings(mappings: dict[str, str | None]) -> dict[str, str | None]:
    """Ensure the essential generic fields are present before calculations begin."""

    role_columns = {
        role: get_mapping_column(mappings, role)
        for role in {
            "identifier",
            "date",
            "customer",
            "phone",
            "address",
            "total_amount",
            "amount_paid",
            "outstanding_balance",
        }
    }
    missing_roles = [role for role in REQUIRED_MAPPING_ROLES if not role_columns[role]]
    if missing_roles:
        raise DashboardProcessingError("Map a customer column before generating the dashboard.")
    if not role_columns["outstanding_balance"] and not role_columns["total_amount"]:
        raise DashboardProcessingError(
            "Map an outstanding balance or total amount column before generating the dashboard."
        )
    return role_columns


def as_text(value: Any) -> str | None:
    if is_missing(value):
        return None
    return str(value).strip() or None


def as_amount(value: Any) -> float | None:
    if is_missing(value):
        return None
    if isinstance(value, Number) and not isinstance(value, bool):
        return float(value)
    normalized = str(value).replace(",", "").replace(" ", "")
    normalized = "".join(character for character in normalized if character.isdigit() or character in ".-")
    try:
        return float(normalized) if normalized not in {"", "-", "."} else None
    except ValueError:
        return None


def as_date(value: Any) -> str | None:
    if is_missing(value):
        return None
    if isinstance(value, (date, datetime, pd.Timestamp)):
        return value.date().isoformat() if isinstance(value, datetime) else value.isoformat()
    parsed = pd.to_datetime(str(value), errors="coerce", format="mixed")
    return parsed.date().isoformat() if not pd.isna(parsed) else None


def stable_record_id(workbook_id: UUID, position: int, bill_number: str | None) -> str:
    raw_value = f"{workbook_id}:{position}:{bill_number or ''}".encode()
    return sha256(raw_value).hexdigest()[:24]


def build_dashboard(
    workbook_id: UUID, records: list[dict[str, Any]], request: ColumnMappingRequest
) -> DashboardResponse:
    """Create a deterministic outstanding-balance dashboard from mapped source rows."""

    columns = validate_mappings(request.mappings)
    bills: list[ProcessedBill] = []

    for position, row in enumerate(records):
        customer_name = as_text(row.get(columns["customer"] or ""))
        if not customer_name:
            continue
        total_amount = as_amount(row.get(columns["total_amount"] or ""))
        amount_paid = as_amount(row.get(columns["amount_paid"] or ""))
        source_outstanding = as_amount(row.get(columns["outstanding_balance"] or ""))
        outstanding_balance = (
            source_outstanding
            if source_outstanding is not None
            else (total_amount or 0) - (amount_paid or 0)
        )
        payment_status = (
            "pending" if outstanding_balance > 0 else "overpaid" if outstanding_balance < 0 else "paid"
        )
        bill_number = as_text(row.get(columns["identifier"] or ""))
        bills.append(
            ProcessedBill(
                record_id=stable_record_id(workbook_id, position, bill_number),
                bill_number=bill_number,
                bill_date=as_date(row.get(columns["date"] or "")),
                customer_name=customer_name,
                phone=as_text(row.get(columns["phone"] or "")),
                address=as_text(row.get(columns["address"] or "")),
                total_amount=total_amount,
                amount_paid=amount_paid,
                source_outstanding=source_outstanding,
                outstanding_balance=round(outstanding_balance, 2),
                payment_status=payment_status,
            )
        )

    pending_bills = [bill for bill in bills if bill.outstanding_balance > 0]
    customer_groups: dict[str, list[ProcessedBill]] = {}
    for bill in pending_bills:
        customer_key = bill.customer_name.strip().lower()
        customer_groups.setdefault(customer_key, []).append(bill)

    customers = []
    for customer_key, customer_bills in customer_groups.items():
        oldest_date = min(
            (bill.bill_date for bill in customer_bills if bill.bill_date), default=None
        )
        first_bill = customer_bills[0]
        customers.append(
            CustomerOutstanding(
                customer_key=customer_key,
                customer_name=first_bill.customer_name,
                phone=next((bill.phone for bill in customer_bills if bill.phone), None),
                address=next((bill.address for bill in customer_bills if bill.address), None),
                outstanding_balance=round(sum(bill.outstanding_balance for bill in customer_bills), 2),
                pending_bills=len(customer_bills),
                oldest_pending_bill_date=oldest_date,
            )
        )
    customers.sort(key=lambda customer: customer.outstanding_balance, reverse=True)

    total_billed = (
        round(sum(bill.total_amount or 0 for bill in bills), 2)
        if columns["total_amount"]
        else None
    )
    total_collected = (
        round(sum(bill.amount_paid or 0 for bill in bills), 2)
        if columns["amount_paid"]
        else None
    )
    metrics = DashboardMetrics(
        total_outstanding=round(sum(bill.outstanding_balance for bill in pending_bills), 2),
        pending_bills=len(pending_bills),
        customers_with_outstanding=len(customers),
        overdue_bills=None,
        total_billed=total_billed,
        total_collected=total_collected,
    )
    return DashboardResponse(
        workbook_id=workbook_id,
        metrics=metrics,
        customers=customers,
        bills=bills,
    )
