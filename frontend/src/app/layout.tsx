import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Blue Basket Customer Accounts",
  description: "Customer outstanding and payment management for Blue Basket Laundry.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
