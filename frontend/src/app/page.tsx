"use client";

import { ChangeEvent, DragEvent, FormEvent, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { DashboardData, saveDashboard } from "@/lib/dashboard";

type UploadState = "idle" | "uploading" | "success" | "error";

type UploadResponse = {
  upload_id: string;
  original_filename: string;
  extension: string;
  size_bytes: number;
  inspection: WorkbookInspection;
};

type ColumnInspection = {
  name: string;
  inferred_type: string;
  suggested_role: string | null;
  missing_values: number;
  is_empty: boolean;
  sample_values: unknown[];
};

type SheetInspection = {
  name: string;
  header_row: number | null;
  row_count: number;
  column_count: number;
  duplicate_rows: number;
  columns: ColumnInspection[];
  preview_rows: Record<string, unknown>[];
};

type WorkbookInspection = {
  sheets: SheetInspection[];
};

const apiBaseUrl = process.env.NEXT_PUBLIC_API_BASE_URL;
const supportedExtensions = new Set(["xlsx", "xls", "csv"]);
const mappingOptions = [
  ["", "Ignore"],
  ["identifier", "Identifier / Bill number"],
  ["date", "Bill date"],
  ["customer", "Customer"],
  ["phone", "Phone"],
  ["address", "Address"],
  ["total_amount", "Total amount"],
  ["amount_paid", "Amount paid"],
  ["outstanding_balance", "Outstanding balance"],
] as const;

function defaultMapping(column: ColumnInspection) {
  const name = column.name.toLowerCase();
  if (name.includes("balance") || name.includes("outstanding")) return "outstanding_balance";
  if (name.includes("paid") || name.includes("payment")) return "amount_paid";
  if (name.includes("total") || name.includes("amount") || name.includes("revenue")) return "total_amount";
  return column.suggested_role ?? "";
}

function getFileExtension(file: File) {
  return file.name.split(".").pop()?.toLowerCase() ?? "";
}

function formatFileSize(bytes: number) {
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }

  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function Home() {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadState, setUploadState] = useState<UploadState>("idle");
  const [message, setMessage] = useState<string | null>(null);
  const [uploadResult, setUploadResult] = useState<UploadResponse | null>(null);
  const [selectedSheetIndex, setSelectedSheetIndex] = useState(0);
  const [mappings, setMappings] = useState<Record<string, string>>({});
  const [isProcessing, setIsProcessing] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  function selectFile(file: File | undefined) {
    if (!file) {
      return;
    }

    if (!supportedExtensions.has(getFileExtension(file))) {
      setUploadState("error");
      setMessage("Choose an Excel or CSV file with a .xlsx, .xls, or .csv extension.");
      return;
    }

    setSelectedFile(file);
    setUploadState("idle");
    setMessage(null);
    setUploadResult(null);
    setSelectedSheetIndex(0);
    setMappings({});
  }

  function handleFileInput(event: ChangeEvent<HTMLInputElement>) {
    selectFile(event.target.files?.[0]);
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setIsDragging(false);
    selectFile(event.dataTransfer.files[0]);
  }

  function removeFile() {
    setSelectedFile(null);
    setUploadState("idle");
    setMessage(null);
    setUploadResult(null);
    setSelectedSheetIndex(0);
    setMappings({});

    if (inputRef.current) {
      inputRef.current.value = "";
    }
  }

  async function handleUpload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!selectedFile || !apiBaseUrl) {
      setUploadState("error");
      setMessage(
        !apiBaseUrl
          ? "The API URL is not configured. Create frontend/.env.local from .env.example."
          : "Choose a spreadsheet before uploading.",
      );
      return;
    }

    setUploadState("uploading");
    setMessage(null);
    setUploadResult(null);

    const formData = new FormData();
    formData.append("file", selectedFile);

    try {
      const response = await fetch(
        `${apiBaseUrl.replace(/\/$/, "")}/api/v1/uploads`,
        { method: "POST", body: formData },
      );
      let payload: unknown;

      try {
        payload = await response.json();
      } catch {
        throw new Error(
          response.ok
            ? "The API returned an invalid upload response."
            : `The upload failed with status ${response.status}.`,
        );
      }

      if (!response.ok) {
        throw new Error(
          typeof payload === "object" &&
            payload !== null &&
            "detail" in payload &&
            typeof payload.detail === "string"
            ? payload.detail
            : "The file could not be uploaded.",
        );
      }

      setUploadResult(payload as UploadResponse);
      const firstSheet = (payload as UploadResponse).inspection.sheets[0];
      setMappings(
        Object.fromEntries(firstSheet?.columns.map((column) => [column.name, defaultMapping(column)]) ?? []),
      );
      setUploadState("success");
      setMessage("File received successfully.");
    } catch (error) {
      setUploadState("error");
      setMessage(
        error instanceof Error
          ? error.message
          : "Could not reach the API. Ensure the backend is running.",
      );
    }
  }

  const selectedSheet = uploadResult?.inspection.sheets[selectedSheetIndex];

  function chooseSheet(index: number) {
    if (!uploadResult) return;
    const sheet = uploadResult.inspection.sheets[index];
    setSelectedSheetIndex(index);
    setMappings(Object.fromEntries(sheet.columns.map((column) => [column.name, defaultMapping(column)])));
  }

  async function generateDashboard() {
    if (!uploadResult || !selectedSheet || !apiBaseUrl || isProcessing) return;
    setIsProcessing(true);
    setMessage(null);
    try {
      const response = await fetch(
        `${apiBaseUrl.replace(/\/$/, "")}/api/v1/uploads/${uploadResult.upload_id}/process`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sheet_name: selectedSheet.name, mappings }),
        },
      );
      const payload: unknown = await response.json();
      if (!response.ok) {
        throw new Error(
          typeof payload === "object" && payload !== null && "detail" in payload && typeof payload.detail === "string"
            ? payload.detail
            : "The dashboard could not be generated.",
        );
      }
      const dashboard = payload as Omit<DashboardData, "adjustments" | "notes"> & { workbook_id: string };
      await saveDashboard({
        workbookId: dashboard.workbook_id,
        metrics: dashboard.metrics,
        customers: dashboard.customers,
        bills: dashboard.bills,
        adjustments: [],
        notes: [],
      });
      router.push("/dashboard");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "The dashboard could not be generated.");
    } finally {
      setIsProcessing(false);
    }
  }

  return (
    <main className="min-h-screen bg-[radial-gradient(circle_at_top_left,_#dbeafe,_transparent_31%),radial-gradient(circle_at_bottom_right,_#cffafe,_transparent_28%),#f4f7fb] px-4 py-10 sm:px-6 sm:py-16">
      <section className="mx-auto w-full max-w-2xl rounded-3xl border border-white/80 bg-white/90 p-6 shadow-2xl shadow-indigo-950/10 backdrop-blur sm:p-10">
        <p className="text-sm font-semibold text-indigo-600">Spreadsheet analysis</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-zinc-950 sm:text-4xl">
          Smart Sheet Assistant
        </h1>
        <p className="mt-3 text-slate-600">
          Upload a business spreadsheet to prepare it for analysis. Your file stays
          in memory for this upload step.
        </p>

        <form className="mt-8 space-y-5" onSubmit={handleUpload}>
          <input
            ref={inputRef}
            accept=".xlsx,.xls,.csv"
            className="sr-only"
            id="spreadsheet-upload"
            onChange={handleFileInput}
            type="file"
          />
          <div
            className={`rounded-lg border-2 border-dashed p-8 text-center transition-colors ${
              isDragging
                ? "border-zinc-900 bg-zinc-100"
                : "border-zinc-300 bg-zinc-50"
            }`}
            onDragEnter={(event) => {
              event.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDragOver={(event) => event.preventDefault()}
            onDrop={handleDrop}
          >
            <p className="font-medium text-zinc-900">
              Drag and drop a spreadsheet here
            </p>
            <p className="mt-1 text-sm text-zinc-600">
              XLSX, XLS, or CSV files up to 10 MB
            </p>
            <Button
              className="mt-5"
              onClick={() => inputRef.current?.click()}
              type="button"
              variant="outline"
            >
              Choose file
            </Button>
          </div>

          {selectedFile && (
            <div className="flex flex-col gap-4 rounded-lg border border-zinc-200 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="truncate font-medium text-zinc-900">{selectedFile.name}</p>
                <p className="text-sm text-zinc-600">{formatFileSize(selectedFile.size)}</p>
              </div>
              <div className="flex gap-2">
                <Button
                  onClick={() => inputRef.current?.click()}
                  type="button"
                  variant="outline"
                >
                  Replace
                </Button>
                <Button onClick={removeFile} type="button" variant="ghost">
                  Remove
                </Button>
              </div>
            </div>
          )}

          <Button
            className="w-full"
            disabled={!selectedFile || uploadState === "uploading"}
            type="submit"
          >
            {uploadState === "uploading" ? "Uploading…" : "Upload spreadsheet"}
          </Button>
        </form>

        {message && (
          <p
            aria-live="polite"
            className={`mt-5 rounded-lg border px-4 py-3 text-sm font-medium ${
              uploadState === "success"
                ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                : "border-red-200 bg-red-50 text-red-800"
            }`}
          >
            {message}
          </p>
        )}

        {uploadResult && (
          <section className="mt-8 border-t border-zinc-200 pt-8" aria-labelledby="inspection-title">
            <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <p className="text-sm font-medium text-zinc-500">Upload received</p>
                <h2 id="inspection-title" className="text-xl font-semibold text-zinc-950">
                  Data inspection
                </h2>
              </div>
              <p className="text-sm text-zinc-600">
                {uploadResult.inspection.sheets.length} detected sheet
                {uploadResult.inspection.sheets.length === 1 ? "" : "s"}
              </p>
            </div>

            <dl className="mt-5 grid gap-3 rounded-lg bg-zinc-50 p-4 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-zinc-500">File</dt>
                <dd className="mt-1 break-all font-medium text-zinc-900">
                  {uploadResult.original_filename}
                </dd>
              </div>
              <div>
                <dt className="text-zinc-500">Size</dt>
                <dd className="mt-1 font-medium text-zinc-900">
                  {formatFileSize(uploadResult.size_bytes)}
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-zinc-500">Upload ID</dt>
                <dd className="mt-1 break-all font-mono text-xs text-zinc-900">
                  {uploadResult.upload_id}
                </dd>
              </div>
            </dl>

            <div className="mt-6 flex flex-wrap gap-2" role="tablist" aria-label="Workbook sheets">
              {uploadResult.inspection.sheets.map((sheet, index) => (
                <Button
                  aria-selected={index === selectedSheetIndex}
                  key={sheet.name}
                  onClick={() => chooseSheet(index)}
                  role="tab"
                  size="sm"
                  type="button"
                  variant={index === selectedSheetIndex ? "default" : "outline"}
                >
                  {sheet.name}
                </Button>
              ))}
            </div>

            {selectedSheet && (
              <div className="mt-5 space-y-6" role="tabpanel">
                <div className="grid gap-3 sm:grid-cols-4">
                  <QualityMetric label="Records" value={selectedSheet.row_count} />
                  <QualityMetric label="Columns" value={selectedSheet.column_count} />
                  <QualityMetric
                    label="Header row"
                    value={selectedSheet.header_row ?? "Not detected"}
                  />
                  <QualityMetric label="Duplicate rows" value={selectedSheet.duplicate_rows} />
                </div>

                {selectedSheet.columns.length > 0 ? (
                  <>
                    <div>
                      <h3 className="text-sm font-semibold text-zinc-900">Confirm column mapping</h3>
                      <p className="mt-1 text-sm text-zinc-600">Review the suggested meanings before creating the dashboard.</p>
                      <div className="mt-3 overflow-x-auto rounded-lg border border-zinc-200">
                        <table className="w-full min-w-[640px] text-left text-sm">
                          <thead className="bg-zinc-50 text-zinc-600">
                            <tr>
                              <th className="px-4 py-3 font-medium">Column</th>
                              <th className="px-4 py-3 font-medium">Type</th>
                              <th className="px-4 py-3 font-medium">Mapping</th>
                              <th className="px-4 py-3 font-medium">Missing</th>
                              <th className="px-4 py-3 font-medium">Sample values</th>
                            </tr>
                          </thead>
                          <tbody>
                            {selectedSheet.columns.map((column) => (
                              <tr className="border-t border-zinc-100" key={column.name}>
                                <td className="px-4 py-3 font-medium text-zinc-900">{column.name}</td>
                                <td className="px-4 py-3 capitalize text-zinc-700">
                                  {column.inferred_type}
                                </td>
                                <td className="px-4 py-3"><select className="rounded border border-zinc-300 bg-white px-2 py-1 text-zinc-700" onChange={(event) => setMappings((current) => ({ ...current, [column.name]: event.target.value }))} value={mappings[column.name] ?? ""}>{mappingOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></td>
                                <td className="px-4 py-3 text-zinc-700">
                                  {column.is_empty ? "Empty" : column.missing_values}
                                </td>
                                <td className="max-w-64 px-4 py-3 text-zinc-700">
                                  {column.sample_values.map(String).join(", ") || "—"}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-4">
                      <h3 className="font-semibold text-zinc-900">Ready to generate?</h3>
                      <p className="mt-1 text-sm text-zinc-600">The original file stays unchanged. We use your confirmed mapping to prepare the dashboard.</p>
                      <Button className="mt-4" disabled={isProcessing} onClick={() => void generateDashboard()} type="button">{isProcessing ? "Processing data…" : "Generate dashboard"}</Button>
                      {isProcessing && <p aria-live="polite" className="mt-3 text-sm text-zinc-600">Validating mappings and preparing bills, customers, and dashboard metrics…</p>}
                    </div>

                    <div>
                      <h3 className="text-sm font-semibold text-zinc-900">Data preview</h3>
                      <div className="mt-3 overflow-x-auto rounded-lg border border-zinc-200">
                        <table className="w-full min-w-[640px] text-left text-sm">
                          <thead className="bg-zinc-50 text-zinc-600">
                            <tr>
                              {selectedSheet.columns.map((column) => (
                                <th className="px-4 py-3 font-medium" key={column.name}>
                                  {column.name}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {selectedSheet.preview_rows.map((row, rowIndex) => (
                              <tr className="border-t border-zinc-100" key={rowIndex}>
                                {selectedSheet.columns.map((column) => (
                                  <td className="max-w-64 truncate px-4 py-3 text-zinc-700" key={column.name}>
                                    {row[column.name] === null || row[column.name] === undefined
                                      ? "—"
                                      : String(row[column.name])}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </>
                ) : (
                  <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
                    A tabular header could not be detected in this sheet.
                  </p>
                )}
              </div>
            )}
          </section>
        )}
      </section>
    </main>
  );
}

function QualityMetric({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="rounded-lg bg-zinc-50 p-3">
      <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">{label}</p>
      <p className="mt-1 text-lg font-semibold text-zinc-900">{value}</p>
    </div>
  );
}
