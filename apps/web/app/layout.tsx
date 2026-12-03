import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "SSH Cloud Manager",
  description: "A self-hosted SSH workspace.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
