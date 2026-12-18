"use client";

import { ChangeEvent, DragEvent, FormEvent, useRef, useState } from "react";

import { Button } from "@/components/ui/button";

type UploadState = "idle" | "uploading" | "success" | "error";

type UploadResponse = {
  upload_id: string;
  original_filename: string;
  extension: string;
  size_bytes: number;
};

const apiBaseUrl = process.env.NEXT_PUBLIC_API_BASE_URL;
const supportedExtensions = new Set(["xlsx", "xls", "csv"]);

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
  const inputRef = useRef<HTMLInputElement>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadState, setUploadState] = useState<UploadState>("idle");
  const [message, setMessage] = useState<string | null>(null);
  const [uploadResult, setUploadResult] = useState<UploadResponse | null>(null);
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

  return (
    <main className="flex min-h-screen items-center justify-center bg-zinc-50 px-6 py-16">
      <section className="w-full max-w-2xl rounded-xl border border-zinc-200 bg-white p-8 shadow-sm sm:p-10">
        <p className="text-sm font-medium text-zinc-500">Spreadsheet analysis</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-zinc-950 sm:text-4xl">
          Smart Sheet Assistant
        </h1>
        <p className="mt-3 text-zinc-600">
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
        )}
      </section>
    </main>
  );
}
