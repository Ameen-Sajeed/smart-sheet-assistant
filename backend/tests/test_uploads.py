from io import BytesIO
from unittest import TestCase
from uuid import UUID
from zipfile import ZipFile

from fastapi.testclient import TestClient

from app.core.config import settings
from app.main import app


class UploadEndpointTests(TestCase):
    client = TestClient(app)

    @staticmethod
    def create_xlsx() -> bytes:
        """Build a minimal ZIP archive with Excel's required workbook entries."""

        contents = BytesIO()
        with ZipFile(contents, "w") as workbook_archive:
            workbook_archive.writestr("[Content_Types].xml", "<Types />")
            workbook_archive.writestr("_rels/.rels", "<Relationships />")
            workbook_archive.writestr("xl/workbook.xml", "<workbook />")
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

    def test_accepts_valid_csv_upload(self) -> None:
        contents = b"month,revenue\nJanuary,1250\n"
        response = self.post_file("revenue.csv", contents, "text/csv")

        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()["extension"], ".csv")
        self.assertEqual(response.json()["size_bytes"], len(contents))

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
