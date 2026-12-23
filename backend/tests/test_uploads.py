from io import BytesIO
from unittest import TestCase
from uuid import UUID
from zipfile import ZipFile

from fastapi.testclient import TestClient
from openpyxl import Workbook

from app.core.config import settings
from app.main import app


class UploadEndpointTests(TestCase):
    client = TestClient(app)

    @staticmethod
    def create_xlsx() -> bytes:
        """Build a valid workbook with a title above a generic table header."""

        contents = BytesIO()
        workbook = Workbook()
        worksheet = workbook.active
        worksheet.title = "Invoices"
        worksheet.append(["Quarterly report"])
        worksheet.append([])
        worksheet.append([])
        worksheet.append(["Invoice Number", "Invoice Date", "Customer", "Total"])
        worksheet.append(["INV-100", "2026-01-15", "Acme", 120.50])
        worksheet.append(["INV-101", "2026-01-16", "Bright", 80])
        workbook.create_sheet("Notes").append(["Free-form notes"])
        workbook.save(contents)
        return contents.getvalue()

    def post_file(self, filename: str, contents: bytes, content_type: str) -> object:
        return self.client.post(
            "/api/v1/uploads",
            files={"file": (filename, contents, content_type)},
        )

    def test_accepts_valid_xlsx_upload(self) -> None:
        workbook = self.create_xlsx()
        response = self.post_file(
            "sales.xlsx",
            workbook,
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        )

        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()["original_filename"], "sales.xlsx")
        self.assertEqual(response.json()["extension"], ".xlsx")
        self.assertEqual(response.json()["size_bytes"], len(workbook))
        UUID(response.json()["upload_id"])
        inspection = response.json()["inspection"]
        self.assertEqual(len(inspection["sheets"]), 2)
        invoice_sheet = inspection["sheets"][0]
        self.assertEqual(invoice_sheet["header_row"], 4)
        self.assertEqual(invoice_sheet["row_count"], 2)
        self.assertEqual(invoice_sheet["columns"][0]["suggested_role"], "identifier")
        self.assertEqual(invoice_sheet["columns"][1]["inferred_type"], "date")
        self.assertEqual(invoice_sheet["columns"][3]["inferred_type"], "currency")

    def test_accepts_valid_csv_upload(self) -> None:
        contents = b"month,revenue\nJanuary,1250\n"
        response = self.post_file("revenue.csv", contents, "text/csv")

        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()["extension"], ".csv")
        self.assertEqual(response.json()["size_bytes"], len(contents))
        sheet = response.json()["inspection"]["sheets"][0]
        self.assertEqual(sheet["name"], "CSV")
        self.assertEqual(sheet["header_row"], 1)
        self.assertEqual(sheet["columns"][1]["suggested_role"], "amount")

    def test_reports_missing_values_and_duplicate_rows(self) -> None:
        contents = (
            b"Order ID,Order Date,Amount,Customer\n"
            b"ORD-1,2026-01-15,10,Acme\n"
            b"ORD-1,2026-01-15,10,Acme\n"
            b"ORD-2,,25,Bright\n"
        )
        response = self.post_file("orders.csv", contents, "text/csv")

        self.assertEqual(response.status_code, 201)
        sheet = response.json()["inspection"]["sheets"][0]
        self.assertEqual(sheet["duplicate_rows"], 1)
        self.assertEqual(sheet["columns"][0]["suggested_role"], "identifier")
        self.assertEqual(sheet["columns"][1]["inferred_type"], "date")
        self.assertEqual(sheet["columns"][1]["missing_values"], 1)

    def test_rejects_unsupported_file_type(self) -> None:
        response = self.post_file("notes.txt", b"notes", "text/plain")

        self.assertEqual(response.status_code, 415)

    def test_rejects_mismatched_content_type(self) -> None:
        response = self.post_file("revenue.csv", b"month,revenue\n", "image/png")

        self.assertEqual(response.status_code, 415)

    def test_rejects_empty_file(self) -> None:
        response = self.post_file("empty.csv", b"", "text/csv")

        self.assertEqual(response.status_code, 422)

    def test_rejects_oversized_file(self) -> None:
        response = self.post_file(
            "large.csv",
            b"x" * (settings.max_upload_size_bytes + 1),
            "text/csv",
        )

        self.assertEqual(response.status_code, 413)

    def test_rejects_zip_without_excel_workbook_structure(self) -> None:
        contents = BytesIO()
        with ZipFile(contents, "w") as archive:
            archive.writestr("document.txt", "not a workbook")

        response = self.post_file(
            "not-a-workbook.xlsx",
            contents.getvalue(),
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        )

        self.assertEqual(response.status_code, 422)

    def test_sanitizes_uploaded_filename(self) -> None:
        response = self.post_file("../../revenue.csv", b"month,revenue\n", "text/csv")

        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()["original_filename"], "revenue.csv")

    def test_allows_post_from_local_next_development_origin(self) -> None:
        response = self.client.options(
            "/api/v1/uploads",
            headers={
                "Origin": "http://localhost:3000",
                "Access-Control-Request-Method": "POST",
            },
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.headers["access-control-allow-origin"], "http://localhost:3000"
        )

    def test_processes_confirmed_mappings_into_customer_dashboard(self) -> None:
        contents = (
            b"Bill Number,Bill Date,Customer,Phone,Total,Paid,Balance\n"
            b"A-1,2026-01-10,Acme,0500000001,100,25,75\n"
            b"A-2,2026-01-12,Acme,0500000001,80,80,0\n"
            b"B-1,2026-01-11,Bright,0500000002,40,0,40\n"
        )
        upload = self.post_file("outstanding.csv", contents, "text/csv")
        self.assertEqual(upload.status_code, 201)

        response = self.client.post(
            f"/api/v1/uploads/{upload.json()['upload_id']}/process",
            json={
                "sheet_name": "CSV",
                "mappings": {
                    "Bill Number": "identifier",
                    "Bill Date": "date",
                    "Customer": "customer",
                    "Phone": "phone",
                    "Total": "total_amount",
                    "Paid": "amount_paid",
                    "Balance": "outstanding_balance",
                },
            },
        )

        self.assertEqual(response.status_code, 200)
        dashboard = response.json()
        self.assertEqual(dashboard["metrics"]["total_outstanding"], 115)
        self.assertEqual(dashboard["metrics"]["pending_bills"], 2)
        self.assertEqual(dashboard["metrics"]["customers_with_outstanding"], 2)
        self.assertEqual(dashboard["customers"][0]["customer_name"], "Acme")
        self.assertEqual(dashboard["customers"][0]["outstanding_balance"], 75)

    def test_outstanding_totals_reconcile_across_multiple_customer_bills(self) -> None:
        contents = (
            b"Bill Number,Customer,Total,Paid\n"
            b"A-1,Acme,100,20\n"
            b"A-2,Acme,50,10\n"
            b"B-1,Bright,75,25\n"
            b"C-1,Cedar,40,40\n"
        )
        upload = self.post_file("multiple-customers.csv", contents, "text/csv")
        response = self.client.post(
            f"/api/v1/uploads/{upload.json()['upload_id']}/process",
            json={
                "sheet_name": "CSV",
                "mappings": {
                    "Bill Number": "identifier",
                    "Customer": "customer",
                    "Total": "total_amount",
                    "Paid": "amount_paid",
                },
            },
        )

        self.assertEqual(response.status_code, 200)
        dashboard = response.json()
        self.assertEqual(dashboard["metrics"]["total_outstanding"], 170)
        self.assertEqual(dashboard["metrics"]["pending_bills"], 3)
        self.assertEqual(
            sum(customer["outstanding_balance"] for customer in dashboard["customers"]),
            dashboard["metrics"]["total_outstanding"],
        )
        self.assertEqual(dashboard["customers"][0]["customer_name"], "Acme")
        self.assertEqual(dashboard["customers"][0]["outstanding_balance"], 120)

    def test_requires_customer_and_amount_or_balance_mapping(self) -> None:
        upload = self.post_file("outstanding.csv", b"Customer,Total\nAcme,10\n", "text/csv")

        response = self.client.post(
            f"/api/v1/uploads/{upload.json()['upload_id']}/process",
            json={"sheet_name": "CSV", "mappings": {"Customer": "customer"}},
        )

        self.assertEqual(response.status_code, 422)
