import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "AgentRL Studio",
  description: "Versioned rollouts, trajectories, rewards and training provenance.",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}

