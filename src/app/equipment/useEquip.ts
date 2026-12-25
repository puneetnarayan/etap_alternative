"use client";

import { useRef, useState } from "react";
import { restoreEquip, setEquip, snapEquip, type Ecr, type EquipEdit, type EquipSnap } from "@/core";
import { editEcr } from "../projects/store";

/** Changes the equipment details of an ECR, with undo. Undo puts back only the items it touched: others may work on the rest. */
export function useEquip(project: string | undefined, ecr: Ecr | undefined) {
  const past = useRef<EquipSnap[]>([]), future = useRef<EquipSnap[]>([]), of = useRef("");
  const [, turn] = useState(0);
  if (of.current !== (ecr?.id ?? "")) { of.current = ecr?.id ?? ""; past.current = []; future.current = []; }
  const go = (f: (e: Ecr) => Ecr): EquipSnap | null => {
    if (!project || !ecr) return null;
    const n = f(ecr), was = snapEquip(ecr, n);
    if (!Object.keys(was).length) return null;
    editEcr(project, ecr.id, f);
    turn((x) => x + 1);
    return was;
  };
  const step = (from: typeof past, to: typeof past) => { const v = from.current.pop(); if (!v) return; const was = go((e) => restoreEquip(e, v)); if (was) to.current.push(was); };
  return {
    set: (edits: EquipEdit[]) => { const was = go((e) => setEquip(e, edits)); if (was) { past.current = [...past.current.slice(-50), was]; future.current = []; } return !!was; },
    undo: () => step(past, future), redo: () => step(future, past), canUndo: past.current.length > 0, canRedo: future.current.length > 0,
  };
}
