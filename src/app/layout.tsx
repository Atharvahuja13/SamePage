import type { Metadata } from "next";
import "./globals.css";
import { WorkspaceGuide } from "@/components/workspace-guide";

export const metadata: Metadata = {
  title: "SamePage — different minds, one direction",
  description: "See where teammates interpret a shared brief differently. SamePage surfaces the decision, asks the right question, and helps the team confirm one direction.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en" data-scroll-behavior="smooth"><body>{children}<WorkspaceGuide /></body></html>;
}

