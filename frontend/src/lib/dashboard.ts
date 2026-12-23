export type Bill = {
  record_id: string;
  bill_number: string | null;
  bill_date: string | null;
  customer_name: string;
  phone: string | null;
  address: string | null;
  total_amount: number | null;
  amount_paid: number | null;
  source_outstanding: number | null;
  outstanding_balance: number;
  payment_status: string;
};

export type Customer = {
  customer_key: string;
  customer_name: string;
  phone: string | null;
  address: string | null;
  outstanding_balance: number;
  pending_bills: number;
  oldest_pending_bill_date: string | null;
};

export type PaymentAdjustment = {
  id: string;
  bill_record_id: string;
  amount: number;
  recorded_at: string;
};

export type CustomerNote = {
  id: string;
  customer_key: string;
  text: string;
  created_at: string;
};

export type DashboardData = {
  workbookId: string;
  metrics: Record<string, number | null>;
  customers: Customer[];
  bills: Bill[];
  adjustments: PaymentAdjustment[];
  notes: CustomerNote[];
};

const databaseName = "smart-sheet-assistant";
const storeName = "dashboard";
const currentDashboardKey = "current";

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(storeName);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function transaction<T>(
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const database = await openDatabase();
  return new Promise<T>((resolve, reject) => {
    const request = action(database.transaction(storeName, mode).objectStore(storeName));
    request.onsuccess = () => resolve(request.result as T);
    request.onerror = () => reject(request.error);
  }).finally(() => database.close());
}

export function loadDashboard() {
  return transaction<DashboardData | undefined>("readonly", (store) =>
    store.get(currentDashboardKey),
  );
}

export function saveDashboard(data: DashboardData) {
  return transaction<IDBValidKey>("readwrite", (store) =>
    store.put(data, currentDashboardKey),
  );
}

export function clearDashboard() {
  return transaction<undefined>("readwrite", (store) => store.delete(currentDashboardKey));
}

export function calculateDashboard(data: DashboardData) {
  const adjustmentByBill = new Map<string, number>();
  for (const adjustment of data.adjustments) {
    adjustmentByBill.set(
      adjustment.bill_record_id,
      (adjustmentByBill.get(adjustment.bill_record_id) ?? 0) + adjustment.amount,
    );
  }
  const bills = data.bills.map((bill) => {
    const outstanding = Math.max(
      0,
      Number((bill.outstanding_balance - (adjustmentByBill.get(bill.record_id) ?? 0)).toFixed(2)),
    );
    return { ...bill, outstanding_balance: outstanding, payment_status: outstanding > 0 ? "pending" : "paid" };
  });
  const pendingBills = bills.filter((bill) => bill.outstanding_balance > 0);
  const groups = new Map<string, Bill[]>();
  for (const bill of pendingBills) {
    const key = bill.customer_name.trim().toLowerCase();
    groups.set(key, [...(groups.get(key) ?? []), bill]);
  }
  const customers = [...groups.entries()]
    .map(([customer_key, customerBills]) => {
      const first = customerBills[0];
      const dates = customerBills.map((bill) => bill.bill_date).filter(Boolean).sort();
      return {
        customer_key,
        customer_name: first.customer_name,
        phone: customerBills.find((bill) => bill.phone)?.phone ?? null,
        address: customerBills.find((bill) => bill.address)?.address ?? null,
        outstanding_balance: Number(customerBills.reduce((sum, bill) => sum + bill.outstanding_balance, 0).toFixed(2)),
        pending_bills: customerBills.length,
        oldest_pending_bill_date: dates[0] ?? null,
      };
    })
    .sort((left, right) => right.outstanding_balance - left.outstanding_balance);
  return {
    bills,
    customers,
    metrics: {
      total_outstanding: Number(pendingBills.reduce((sum, bill) => sum + bill.outstanding_balance, 0).toFixed(2)),
      pending_bills: pendingBills.length,
      customers_with_outstanding: customers.length,
      total_collected: data.bills.some((bill) => bill.amount_paid !== null)
        ? Number(data.bills.reduce((sum, bill) => sum + (bill.amount_paid ?? 0), 0).toFixed(2))
        : null,
      total_billed: data.bills.some((bill) => bill.total_amount !== null)
        ? Number(data.bills.reduce((sum, bill) => sum + (bill.total_amount ?? 0), 0).toFixed(2))
        : null,
    },
  };
}
