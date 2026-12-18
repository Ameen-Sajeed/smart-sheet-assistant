import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Smart Sheet Assistant",
  description: "Excel-to-business-intelligence platform for SMEs.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
