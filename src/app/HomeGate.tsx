"use client";

import type { ReactNode } from "react";
import { useShell } from "./AppShell";
import Dashboard from "./Dashboard";
import LoadListZones from "./LoadListZones";

/** Home: the original text in the classic view, the dashboard (with that text folded in) in views A, B and C. */
export default function HomeGate({ children }: { children: ReactNode }) {
  const { view } = useShell();
  return view === "classic" ? <><LoadListZones />{children}</> : <Dashboard>{children}</Dashboard>;
}
