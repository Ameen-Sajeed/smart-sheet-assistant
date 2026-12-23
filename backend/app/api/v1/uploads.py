from io import BytesIO
from pathlib import Path
from uuid import uuid4
from zipfile import BadZipFile, ZipFile

from fastapi import APIRouter, File, HTTPException, UploadFile, status

from app.core.config import settings
from app.schemas.uploads import UploadResponse
from app.services.inspection import WorkbookInspectionError, inspect_workbook
from app.services.upload_sessions import UploadedWorkbook, upload_sessions


router = APIRouter(tags=["uploads"])

SUPPORTED_EXTENSIONS = {".csv", ".xls", ".xlsx"}
ALLOWED_CONTENT_TYPES = {
    ".csv": {"text/csv", "text/plain", "application/csv"},
    ".xls": {"application/vnd.ms-excel"},
    ".xlsx": {
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    },
}
GENERIC_CONTENT_TYPES = {"application/octet-stream", ""}
CHUNK_SIZE_BYTES = 64 * 1024
XLSX_REQUIRED_ENTRIES = {"[Content_Types].xml", "_rels/.rels", "xl/workbook.xml"}
XLS_SIGNATURE = bytes.fromhex("D0CF11E0A1B11AE1")


def get_safe_filename(filename: str | None) -> str:
    """Return a filename for metadata without treating user input as a path."""

    return (filename or "").replace("\\", "/").rsplit("/", maxsplit=1)[-1]


def validate_content_type(extension: str, content_type: str | None) -> None:
    """Reject explicitly incompatible media types while allowing generic browsers types."""

    normalized_content_type = (content_type or "").lower()
    if normalized_content_type in GENERIC_CONTENT_TYPES:
        return

    if normalized_content_type not in ALLOWED_CONTENT_TYPES[extension]:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail="The file content type does not match its extension.",
        )


async def read_upload(upload: UploadFile) -> bytes:
    """Read an upload in bounded chunks while enforcing the configured size limit."""

    contents = bytearray()

    while chunk := await upload.read(CHUNK_SIZE_BYTES):
        contents.extend(chunk)
        if len(contents) > settings.max_upload_size_bytes:
            raise HTTPException(
                status_code=status.HTTP_413_CONTENT_TOO_LARGE,
                detail=(
                    "The uploaded file exceeds the maximum size of "
                    f"{settings.max_upload_size_bytes // (1024 * 1024)} MB."
                ),
            )

    return bytes(contents)


def validate_csv(contents: bytes) -> None:
    """Ensure CSV uploads contain non-empty UTF-8 text."""

    try:
        is_empty = not contents.decode("utf-8-sig").strip()
    except UnicodeDecodeError as error:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="CSV files must use UTF-8 text encoding.",
        ) from error

    if is_empty:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="The uploaded file is empty.",
        )


def validate_xls(contents: bytes) -> None:
    """Check the OLE Compound File signature used by legacy XLS workbooks."""

    if not contents.startswith(XLS_SIGNATURE):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="The XLS file does not have a valid workbook signature.",
        )


def validate_xlsx(contents: bytes) -> None:
    """Verify that the ZIP container has the required Excel workbook entries."""

    try:
        with ZipFile(BytesIO(contents)) as workbook_archive:
            workbook_entries = set(workbook_archive.namelist())
    except BadZipFile as error:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="The XLSX file is not a valid Excel workbook archive.",
        ) from error

    if not XLSX_REQUIRED_ENTRIES.issubset(workbook_entries):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="The XLSX file is missing required Excel workbook content.",
        )


def validate_contents(extension: str, contents: bytes) -> None:
    """Perform format-specific validation for a supported spreadsheet upload."""

    if not contents:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="The uploaded file is empty.",
        )

    if extension == ".csv":
        validate_csv(contents)
    elif extension == ".xls":
        validate_xls(contents)
    else:
        validate_xlsx(contents)


@router.post("/uploads", response_model=UploadResponse, status_code=status.HTTP_201_CREATED)
async def upload_spreadsheet(file: UploadFile = File(...)) -> UploadResponse:
    """Receive and validate one spreadsheet upload without persisting its contents."""

    filename = get_safe_filename(file.filename)
    extension = Path(filename).suffix.lower()

    if not filename or extension not in SUPPORTED_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail="Supported file types are .xlsx, .xls, and .csv.",
        )

    validate_content_type(extension, file.content_type)

    try:
        contents = await read_upload(file)
        validate_contents(extension, contents)
        inspection = inspect_workbook(contents, extension)
    except WorkbookInspectionError as error:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(error),
        ) from error
    finally:
        await file.close()

    upload_id = uuid4()
    upload_sessions.save(
        upload_id,
        UploadedWorkbook(contents=contents, extension=extension, inspection=inspection),
    )
    return UploadResponse(
        upload_id=upload_id,
        original_filename=filename,
        extension=extension,
        size_bytes=len(contents),
        inspection=inspection,
    )
