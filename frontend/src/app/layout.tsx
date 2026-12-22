import type { Metadata } from "next";
import "./globals.css";

import { SocketProvider } from "../app/providers/socketProvider";
import { SocketDebug } from "../app/components/socketdebug";

export const metadata: Metadata = {
  title: "FINATS | Personal finance clarity",
  description: "FINATS helps you understand your income, spending, savings, and financial goals.",
};




export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <SocketProvider>
          <SocketDebug />
          {children}
        </SocketProvider>
      </body>
    </html>
  );
}