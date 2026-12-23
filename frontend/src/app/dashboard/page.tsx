"use client";

import { ChangeEvent, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import {
  Bill,
  CustomerNote,
  DashboardData,
  PaymentAdjustment,
  calculateDashboard,
  clearDashboard,
  loadDashboard,
  saveDashboard,
} from "@/lib/dashboard";

const pageSize = 10;

function currency(value: number | null) {
  return value === null ? "Not available" : value.toLocaleString(undefined, { maximumFractionDigits: 2 });
}

export default function DashboardPage() {
  const router = useRouter();
  const [data, setData] = useState<DashboardData | null>(null);
  const [activeView, setActiveView] = useState<"overview" | "customers" | "bills">("overview");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("pending");
  const [minimumOutstanding, setMinimumOutstanding] = useState("");
  const [sortBy, setSortBy] = useState<"outstanding" | "date" | "customer">("outstanding");
  const [page, setPage] = useState(1);
  const [selectedCustomer, setSelectedCustomer] = useState<string | null>(null);
  const [paymentBill, setPaymentBill] = useState<Bill | null>(null);
  const [paymentAmount, setPaymentAmount] = useState("");
  const [noteText, setNoteText] = useState("");

  useEffect(() => {
    void loadDashboard().then((loaded) => setData(loaded ?? null));
  }, []);

  const calculated = useMemo(() => (data ? calculateDashboard(data) : null), [data]);
  const visibleBills = useMemo(() => {
    if (!calculated) return [];
    const normalizedSearch = search.toLowerCase().trim();
    const minimum = Number(minimumOutstanding) || 0;
    return calculated.bills
      .filter((bill) => statusFilter === "all" || bill.payment_status === statusFilter)
      .filter((bill) => bill.outstanding_balance >= minimum)
      .filter((bill) => !selectedCustomer || bill.customer_name.toLowerCase() === selectedCustomer)
      .filter((bill) =>
        !normalizedSearch || [bill.customer_name, bill.phone, bill.bill_number]
          .filter(Boolean)
          .some((value) => value?.toLowerCase().includes(normalizedSearch)),
      )
      .sort((left, right) => {
        if (sortBy === "customer") return left.customer_name.localeCompare(right.customer_name);
        if (sortBy === "date") return (right.bill_date ?? "").localeCompare(left.bill_date ?? "");
        return right.outstanding_balance - left.outstanding_balance;
      });
  }, [calculated, minimumOutstanding, search, selectedCustomer, sortBy, statusFilter]);
  const totalPages = Math.max(1, Math.ceil(visibleBills.length / pageSize));
  const pagedBills = visibleBills.slice((page - 1) * pageSize, page * pageSize);

  function updateData(mutator: (current: DashboardData) => DashboardData) {
    if (!data) return;
    const next = mutator(data);
    setData(next);
    void saveDashboard(next);
  }

  function recordPayment(full: boolean) {
    if (!paymentBill || !data || !calculated) return;
    const effectiveBill = calculated.bills.find((bill) => bill.record_id === paymentBill.record_id);
    const amount = full ? effectiveBill?.outstanding_balance ?? 0 : Number(paymentAmount);
    if (!Number.isFinite(amount) || amount <= 0 || amount > (effectiveBill?.outstanding_balance ?? 0)) return;
    if (full && !window.confirm("Mark this bill as fully paid? This records a local payment adjustment.")) return;
    const adjustment: PaymentAdjustment = {
      id: crypto.randomUUID(),
      bill_record_id: paymentBill.record_id,
      amount,
      recorded_at: new Date().toISOString(),
    };
    updateData((current) => ({ ...current, adjustments: [...current.adjustments, adjustment] }));
    setPaymentBill(null);
    setPaymentAmount("");
  }

  function addNote() {
    if (!data || !selectedCustomer || !noteText.trim()) return;
    const note: CustomerNote = {
      id: crypto.randomUUID(),
      customer_key: selectedCustomer,
      text: noteText.trim(),
      created_at: new Date().toISOString(),
    };
    updateData((current) => ({ ...current, notes: [...current.notes, note] }));
    setNoteText("");
  }

  function exportCsv() {
    const header = ["Bill number", "Bill date", "Customer", "Phone", "Address", "Total", "Paid", "Outstanding", "Status"];
    const rows = visibleBills.map((bill) => [bill.bill_number, bill.bill_date, bill.customer_name, bill.phone, bill.address, bill.total_amount, bill.amount_paid, bill.outstanding_balance, bill.payment_status]);
    const csv = [header, ...rows].map((row) => row.map((value) => `"${String(value ?? "").replaceAll('"', '""')}"`).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "pending-bills.csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  if (!data || !calculated) {
    return <main className="mx-auto max-w-xl p-10"><h1 className="text-2xl font-semibold">No dashboard data</h1><p className="mt-3 text-zinc-600">Upload and process a workbook to create a local dashboard.</p><Button className="mt-6" onClick={() => router.push("/")}>Back to upload</Button></main>;
  }

  const selectedNotes = data.notes.filter((note) => note.customer_key === selectedCustomer);
  return (
    <main className="min-h-screen bg-zinc-50 p-6 sm:p-10">
      <div className="mx-auto max-w-7xl">
        <header className="flex flex-col gap-4 border-b border-zinc-200 pb-6 sm:flex-row sm:items-center sm:justify-between">
          <div><p className="text-sm font-medium text-zinc-500">Customer outstanding</p><h1 className="text-3xl font-semibold">Smart Sheet Assistant</h1></div>
          <Button onClick={() => { void clearDashboard().then(() => router.push("/")); }} variant="outline">Clear workbook</Button>
        </header>
        <nav className="mt-6 flex gap-2" aria-label="Dashboard navigation">
          {(["overview", "customers", "bills"] as const).map((view) => <Button key={view} onClick={() => { setActiveView(view); setPage(1); }} size="sm" variant={activeView === view ? "default" : "outline"}>{view === "bills" ? "Pending Bills" : view[0].toUpperCase() + view.slice(1)}</Button>)}
        </nav>

        {activeView === "overview" && <><section className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4"><Metric label="Total outstanding" value={currency(calculated.metrics.total_outstanding)} /><Metric label="Pending bills" value={String(calculated.metrics.pending_bills)} /><Metric label="Customers with outstanding" value={String(calculated.metrics.customers_with_outstanding)} /><Metric label="Amount collected" value={currency(calculated.metrics.total_collected)} /></section><CustomerTable customers={calculated.customers} onSelect={(customer) => { setSelectedCustomer(customer.customer_key); setActiveView("bills"); }} /></>}
        {activeView === "customers" && <CustomerTable customers={calculated.customers} onSelect={(customer) => { setSelectedCustomer(customer.customer_key); setActiveView("bills"); }} />}
        {activeView === "bills" && <section className="mt-6 space-y-4"><div className="grid gap-3 rounded-lg border border-zinc-200 bg-white p-4 sm:grid-cols-4"><input className="rounded border border-zinc-300 px-3 py-2" onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder="Search customer, phone, bill" value={search} /><select className="rounded border border-zinc-300 px-3 py-2" onChange={(event) => { setStatusFilter(event.target.value); setPage(1); }} value={statusFilter}><option value="pending">Pending</option><option value="paid">Paid</option><option value="all">All statuses</option></select><input className="rounded border border-zinc-300 px-3 py-2" min="0" onChange={(event) => { setMinimumOutstanding(event.target.value); setPage(1); }} placeholder="Min outstanding" type="number" value={minimumOutstanding} /><select className="rounded border border-zinc-300 px-3 py-2" onChange={(event) => setSortBy(event.target.value as typeof sortBy)} value={sortBy}><option value="outstanding">Highest outstanding</option><option value="date">Newest bill date</option><option value="customer">Customer name</option></select></div><div className="flex flex-wrap gap-2"><Button onClick={exportCsv} size="sm" variant="outline">Export filtered CSV</Button>{selectedCustomer && <Button onClick={() => setSelectedCustomer(null)} size="sm" variant="ghost">Clear customer drill-down</Button>}</div><BillTable bills={pagedBills} onPayment={setPaymentBill} /><div className="flex items-center justify-between text-sm"><span>Page {page} of {totalPages}</span><div className="flex gap-2"><Button disabled={page === 1} onClick={() => setPage(page - 1)} size="sm" variant="outline">Previous</Button><Button disabled={page === totalPages} onClick={() => setPage(page + 1)} size="sm" variant="outline">Next</Button></div></div></section>}

        {selectedCustomer && <section className="mt-6 rounded-lg border border-zinc-200 bg-white p-4"><h2 className="font-semibold">Customer follow-up notes</h2><div className="mt-3 flex gap-2"><input className="min-w-0 flex-1 rounded border border-zinc-300 px-3 py-2" onChange={(event) => setNoteText(event.target.value)} placeholder="Add a follow-up note" value={noteText} /><Button onClick={addNote}>Add note</Button></div><ul className="mt-4 space-y-2 text-sm">{selectedNotes.map((note) => <li className="rounded bg-zinc-50 p-3" key={note.id}>{note.text}<span className="ml-2 text-zinc-500">{new Date(note.created_at).toLocaleString()}</span></li>)}</ul></section>}
        {paymentBill && <PaymentDialog bill={paymentBill} onCancel={() => setPaymentBill(null)} onFull={() => recordPayment(true)} onPartial={() => recordPayment(false)} onValueChange={setPaymentAmount} value={paymentAmount} />}
      </div>
    </main>
  );
}

function Metric({ label, value }: { label: string; value: string }) { return <div className="rounded-lg border border-zinc-200 bg-white p-5"><p className="text-sm text-zinc-500">{label}</p><p className="mt-2 text-2xl font-semibold">{value}</p></div>; }
function CustomerTable({ customers, onSelect }: { customers: ReturnType<typeof calculateDashboard>["customers"]; onSelect: (customer: ReturnType<typeof calculateDashboard>["customers"][number]) => void }) { return <section className="mt-6 overflow-x-auto rounded-lg border border-zinc-200 bg-white"><table className="w-full min-w-[720px] text-left text-sm"><thead className="bg-zinc-50 text-zinc-600"><tr><th className="p-3">Customer</th><th className="p-3">Phone</th><th className="p-3">Address</th><th className="p-3">Outstanding</th><th className="p-3">Pending bills</th><th className="p-3">Oldest bill</th></tr></thead><tbody>{customers.map((customer) => <tr className="border-t" key={customer.customer_key} onClick={() => onSelect(customer)}><td className="p-3 font-medium">{customer.customer_name}</td><td className="p-3">{customer.phone ?? "—"}</td><td className="p-3">{customer.address ?? "—"}</td><td className="p-3 font-semibold">{currency(customer.outstanding_balance)}</td><td className="p-3">{customer.pending_bills}</td><td className="p-3">{customer.oldest_pending_bill_date ?? "—"}</td></tr>)}</tbody></table></section>; }
function BillTable({ bills, onPayment }: { bills: Bill[]; onPayment: (bill: Bill) => void }) { return <div className="overflow-x-auto rounded-lg border border-zinc-200 bg-white"><table className="w-full min-w-[1050px] text-left text-sm"><thead className="bg-zinc-50 text-zinc-600"><tr>{["Bill", "Date", "Customer", "Phone", "Address", "Total", "Paid", "Outstanding", "Status", ""].map((label) => <th className="p-3" key={label}>{label}</th>)}</tr></thead><tbody>{bills.map((bill) => <tr className="border-t" key={bill.record_id}><td className="p-3">{bill.bill_number ?? "—"}</td><td className="p-3">{bill.bill_date ?? "—"}</td><td className="p-3">{bill.customer_name}</td><td className="p-3">{bill.phone ?? "—"}</td><td className="p-3">{bill.address ?? "—"}</td><td className="p-3">{currency(bill.total_amount)}</td><td className="p-3">{currency(bill.amount_paid)}</td><td className="p-3 font-semibold">{currency(bill.outstanding_balance)}</td><td className="p-3 capitalize">{bill.payment_status}</td><td className="p-3">{bill.outstanding_balance > 0 && <Button onClick={() => onPayment(bill)} size="sm" variant="outline">Payment</Button>}</td></tr>)}</tbody></table></div>; }
function PaymentDialog({ bill, value, onValueChange, onFull, onPartial, onCancel }: { bill: Bill; value: string; onValueChange: (value: string) => void; onFull: () => void; onPartial: () => void; onCancel: () => void }) { return <div className="fixed inset-0 flex items-center justify-center bg-black/30 p-4"><div className="w-full max-w-md rounded-lg bg-white p-6 shadow-xl"><h2 className="text-lg font-semibold">Record payment</h2><p className="mt-2 text-sm text-zinc-600">Bill {bill.bill_number ?? "—"}: {currency(bill.outstanding_balance)} remaining.</p><input className="mt-4 w-full rounded border border-zinc-300 px-3 py-2" min="0" onChange={(event: ChangeEvent<HTMLInputElement>) => onValueChange(event.target.value)} placeholder="Partial payment amount" type="number" value={value} /><div className="mt-5 flex flex-wrap gap-2"><Button onClick={onPartial} variant="outline">Record partial payment</Button><Button onClick={onFull}>Mark fully paid</Button><Button onClick={onCancel} variant="ghost">Cancel</Button></div></div></div>; }
