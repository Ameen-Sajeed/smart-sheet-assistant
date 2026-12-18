"use client";

import { useEffect, useState } from "react";

type ConnectionState = "loading" | "connected" | "error";

const apiBaseUrl = process.env.NEXT_PUBLIC_API_BASE_URL;

export default function Home() {
  const [connectionState, setConnectionState] =
    useState<ConnectionState>(apiBaseUrl ? "loading" : "error");

  useEffect(() => {
    if (!apiBaseUrl) {
      return;
    }

    const controller = new AbortController();
    const statusUrl = `${apiBaseUrl.replace(/\/$/, "")}/api/v1/status`;

    async function checkApiStatus() {
      try {
        const response = await fetch(statusUrl, { signal: controller.signal });

        if (!response.ok) {
          throw new Error("API status check failed");
        }

        const data: { status?: string } = await response.json();
        setConnectionState(data.status === "operational" ? "connected" : "error");
      } catch (error) {
        if (!(error instanceof DOMException && error.name === "AbortError")) {
          setConnectionState("error");
        }
      }
    }

    void checkApiStatus();

    return () => controller.abort();
  }, []);

  const statusDetails = {
    loading: {
      label: "Checking API connection…",
      className: "border-amber-200 bg-amber-50 text-amber-800",
    },
    connected: {
      label: "API connected",
      className: "border-emerald-200 bg-emerald-50 text-emerald-800",
    },
    error: {
      label: "Unable to connect to the API",
      className: "border-red-200 bg-red-50 text-red-800",
    },
  }[connectionState];

  return (
    <main className="flex min-h-screen items-center justify-center bg-zinc-50 px-6 py-16">
      <section className="w-full max-w-xl rounded-xl border border-zinc-200 bg-white p-8 shadow-sm">
        <p className="text-sm font-medium text-zinc-500">Platform status</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-zinc-950">
          Smart Sheet Assistant
        </h1>
        <p className="mt-3 text-zinc-600">
          Excel-to-business-intelligence tools for SMEs.
        </p>
        <p
          aria-live="polite"
          className={`mt-8 rounded-lg border px-4 py-3 text-sm font-medium ${statusDetails.className}`}
        >
          {statusDetails.label}
        </p>
      </section>
      </main>
  );
}
