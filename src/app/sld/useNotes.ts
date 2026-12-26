"use client";

import { useMemo } from "react";
import { drawNotes, shownFields, type DrawNotes, type ListKind, type SldModel } from "@/core";
import { useShell } from "../AppShell";
import { useLibrary } from "../library/store";
import { here, usePlant } from "../projects/store";
import { summaryNow } from "../projects/useSummary";

/** The equipment data chosen for the SLD of the open PMCC or IMCC list. `wait`: the choice is not read yet, so a file made now could lack it. */
export function useNotes(kind: ListKind): { notes?: DrawNotes; wait: boolean; error: string } {
  const { lib, ready, error } = useLibrary(), { assumptions, basis } = useShell(), { ecr, pmcc, imcc } = here(usePlant()), panel = (kind === "pmcc" ? pmcc : imcc)?.id;
  const notes = useMemo(() => (ecr && panel && shownFields(lib, kind, "sld").length ? drawNotes(lib, ecr, summaryNow(ecr, assumptions, basis), kind, panel) : undefined), [lib, ecr, panel, kind, assumptions, basis]);
  return { notes, wait: !ready && !error, error: ready ? "" : error };
}
export const withNotes = (m: SldModel | null, equipNotes?: DrawNotes): SldModel | null => (m && equipNotes ? { ...m, equipNotes } : m);
