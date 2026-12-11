import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "FINATS | Personal finance clarity",
  description: "FINATS helps you understand your income, spending, savings, and financial goals.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="app-body">{children}</body>
    </html>
  );
}
