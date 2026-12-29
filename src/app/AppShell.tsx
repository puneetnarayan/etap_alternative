"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Fragment, createContext, useCallback, useContext, useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { DEFAULT_MCC_ASSUMPTIONS, type MccAssumptions } from "@/core/mcc-breaker";
import { DEFAULT_DESIGN_BASIS, type DesignBasisSettings } from "@/core/design-basis";
import { loadBasis, saveBasis } from "./designBasisStore";
import { DEFAULT_ACB_MAX_LOADING, DEFAULT_INCOMER_ACB_A, appendFeedersToSheet, newLoadSheet, classifyFile, designEcr, ecrFeeders, planIntake, sanitizeImccSettings, type ImccDesignSet, type ImccFeederRow, type ListKind } from "@/core";
import { useListEdit, type ListEdit } from "./useListEdit";
import { forgetLoadList, loadLoadList, saveLoadList, type StoredLoadList } from "./loadListStore";
import { GuidedSidebar, Palette, SideNav, TopBar, isViewKey, pageOf, type Badge, type ExportKind, type ViewKey } from "./chrome";
import { useSldModel } from "./useSldModel";
import { kept, keep } from "./keep";
import { readListFile } from "./readList";
import Gate from "./projects/Gate";
import { here, isSample, open as openPlant, openPractice, start as startPlant, usePlant } from "./projects/store";
import PlaceBar from "./projects/PlaceBar";
import ProjectTree from "./projects/ProjectTree";
import type { SldModel } from "@/core";

export type TabKey = "transformers" | "bom" | "imcc";

export type MccStatus =
  | { kind: "idle" }
  | { kind: "busy" }
  | { kind: "done"; name: string; rows: number; missing: number }
  | { kind: "no-list" }
  | { kind: "error"; message: string };

interface Shell {
  status: MccStatus;
  /** Assumptions for the MCC workbook (edited on the MCC page; the sidebar click uses the same ones). */
  assumptions: MccAssumptions;
  setAssumptions: (a: MccAssumptions) => void;
  /** Design-basis settings (starting multiples, thresholds, poles, CT classes, spare runs, incomer rule): edited on the Design basis page. */
  basis: DesignBasisSettings;
  setBasis: (b: DesignBasisSettings) => void;
  /**
   * The one load list of the app (uploaded in the sidebar, kept for this browser tab). With the "Automatic PMCC feeders"
   * switch ON it also holds one outgoing feeder per IMCC incomer; with the switch OFF it is exactly the uploaded list.
   */
  loadList: StoredLoadList | null;
  /** The IMCC tab's link to the rest of the app: the incomer feeders it generates and the switch. */
  imccFeeders: readonly ImccFeederRow[];
  /** The incomers of all IMCCs of the ECR that the open PMCC feeds: with the switch ON they are rows of `loadList`. */
  pmccFeeders: readonly ImccFeederRow[];
  /** Tag of the PMCC that feeds an incomer of the open IMCC list, when it is not the open PMCC. */
  otherPmcc: (imcc: number, incomer: 1 | 2) => string | undefined;
  /** The IMCC load list (file name starting with IMCC) and its design; null until one is added. */
  imccList: StoredLoadList | null;
  imccDesign: ImccDesignSet | null;
  imccError: string;
  /** Takes dropped / chosen files: a PMCC file and / or an IMCC file, identified by their names (docs/imcc.md). */
  /** `as`: dropped on the zone of that list, so the file name does not matter. */
  intake: (files: File[], opts?: { confirmed?: boolean; as?: ListKind }) => Promise<void>;
  /** A file that a zone did not take, and why. */
  refused: Partial<Record<ListKind, Refused>>;
  /** One line per file handled by the last intake. */
  intakeNotice: string;
  /** Maximum loading of an ACB (fraction, default 0.8), adjustable in the IMCC GUI. */
  acbMaxLoading: number;
  setAcbMaxLoading: (v: number) => void;
  /** The incomer ACB size chosen in the IMCC GUI (A): 630, 800, 1000 (default) or 1250. */
  incomerAcbA: number;
  /** `all` also removes the ratings of single IMCCs. */
  setIncomerAcbA: (v: number, all?: boolean) => void;
  /** IMCCs with their own incomer ACB size (A), by number: 1 = IMCC-01. Undefined = back to the default. */
  ownAcbA: Readonly<Record<number, number>>;
  setOwnAcbA: (imcc: number, v: number | undefined) => void;
  /**
   * A click on a sidebar tab asks the page of that tab to download its Excel (the data is already calculated when the
   * file is added). The page runs it once and clears the request.
   */
  pendingDownload: TabKey | null;
  clearDownload: () => void;
  autoFeeders: boolean;
  setAutoFeeders: (on: boolean) => void;
  loadError: string;
  /** Build the MCC workbook from the load list and download it. Only called from a click. */
  generate: () => Promise<void>;
  /** The layout view chosen with the buttons in the top bar (all views show the same data). */
  view: ViewKey;
  setView: (v: ViewKey) => void;
  /** A download asked for in the Export menu that the SLD page runs (it needs the SLD model). */
  exportRequest: ExportKind | null;
  /** The uploaded load list and the ways to change it (without the IMCC incomers that are added to `loadList`). */
  listEdit: ListEdit;
  /** The same for the IMCC load list. */
  imccEdit: ListEdit;
  /** Begins an empty list, to be typed in on the Load list page. */
  startList: (kind: ListKind) => void;
  /** Reads everything saved in the browser again (used by the drawing tab when the other tab changed something). */
  reread: () => void;
  clearExport: () => void;
  /** The SLD model of the current load list (views A, B, C and the IMCC page; null elsewhere in the classic view or without a list). */
  sldModel: SldModel | null;
}

export interface Refused { file: string; text: string; sheet?: unknown[][] }

const ShellContext = createContext<Shell | null>(null);
export const useShell = () => {
  const c = useContext(ShellContext);
  if (!c) throw new Error("useShell must be used inside AppShell");
  return c;
};

function download(buffer: ArrayBuffer, name: string) {
  const blob = new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

const stamp = () => new Date().toISOString().slice(0, 16).replace(/[-:]/g, "").replace("T", "-");

const IMCC_KEY = "opd:imcc:v1";
const VIEW_KEY = "opd:view:v1";
const NAV_KEY = "opd:nav:v1";
// The IMCC tab is a different colour (teal) from the PMCC tabs (blue).
const IMCC_IDLE = "#E3F4F1";
const IMCC_ACTIVE = "#BFE6DF";
const IMCC_BAR = "#009688";
const PMCC_ACTIVE = "#D6E6F7";
const PMCC_BAR = "#4A86C5";
const PMCC_TABS = [{ href: "/transformers", label: "Transformer sizing", icon: "🔌" }] as const;

const MCC_TIP =
  "Purpose: prepares an MCC load schedule with preliminary breaker selections (MCCB / EDO ACB) as an Excel workbook. Click to generate it from your current load list.";

export default function AppShell({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<MccStatus>({ kind: "idle" });
  const [assumptions, setAssumptions] = useState<MccAssumptions>(DEFAULT_MCC_ASSUMPTIONS);
  const [basis, setBasis] = useState<DesignBasisSettings>(DEFAULT_DESIGN_BASIS);
  const [basisLoaded, setBasisLoaded] = useState(false);
  const pathname = usePathname();
  const viewer = pathname === "/sld-view"; // a drawing in its own tab: reads only
  useEffect(() => { if (basisLoaded && !viewer) saveBasis({ assumptions, basis }); }, [assumptions, basis, basisLoaded, viewer]);
  const listEdit = useListEdit("pmcc", () => setStatus({ kind: "idle" }));
  const imccEdit = useListEdit("imcc", () => {});
  const rawList = listEdit.raw, imccList = imccEdit.raw;
  const startList = (kind: ListKind) => { const l = { fileName: `${kind.toUpperCase()}_load_list.xlsx`, sheet: newLoadSheet(kind) }; (kind === "pmcc" ? listEdit : imccEdit).set(l); saveLoadList(kind, l); if (kind === "imcc") forgetOwnAcb(); };
  const clearLists = () => {
    if (!window.confirm("Remove the PMCC and IMCC load lists of the open panels?" + (rawList?.edited || imccList?.edited ? "\n\nA list was changed here. Download it first (Load list page) if you need it." : ""))) return;
    listEdit.set(null); imccEdit.set(null); forgetOwnAcb(); setIntakeNotice(""); setLoadError(""); setRefused({}); forgetLoadList("pmcc"); forgetLoadList("imcc");
  };
  const [intakeNotice, setIntakeNotice] = useState("");
  const [refused, setRefused] = useState<Partial<Record<ListKind, Refused>>>({});
  const [pendingDownload, setPendingDownload] = useState<TabKey | null>(null);
  const [autoFeeders, setAutoFeedersState] = useState(true); // ON by default
  const [acbMaxLoading, setAcbMaxLoadingState] = useState(DEFAULT_ACB_MAX_LOADING);
  const [ownAcbA, setOwnState] = useState<Record<number, number>>({});
  const [incomerAcbA, setIncomerAcbState] = useState<number>(DEFAULT_INCOMER_ACB_A);
  const [loadError, setLoadError] = useState("");
  const [dragging, setDragging] = useState(false);
  const [view, setViewState] = useState<ViewKey>("classic");
  const [exportRequest, setExportRequest] = useState<ExportKind | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  // The sidebar: pinned (beside the page) or not (it pops up over the page from ☰). The choice is kept in this browser;
  // the SLD editor has its own, because its panels need the room.
  const [navPins, setNavPins] = useState<{ main?: boolean; editor?: boolean }>({});
  const [narrow, setNarrow] = useState(false);
  const [peek, setPeek] = useState(false);
  useEffect(() => {
    try { const v = JSON.parse(localStorage.getItem(NAV_KEY) ?? "{}") as { main?: unknown; editor?: unknown }; setNavPins({ main: typeof v?.main === "boolean" ? v.main : undefined, editor: typeof v?.editor === "boolean" ? v.editor : undefined }); } catch { /* defaults */ }
    const q = window.matchMedia("(max-width: 799px)"), f = () => setNarrow(q.matches);
    f(); q.addEventListener("change", f);
    return () => q.removeEventListener("change", f);
  }, []);
  useEffect(() => { try { const v = localStorage.getItem(VIEW_KEY); if (isViewKey(v)) setViewState(v); } catch { /* classic */ } }, []);
  const setView = (v: ViewKey) => { setViewState(v); try { localStorage.setItem(VIEW_KEY, v); } catch { /* ignore */ } };
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPaletteOpen(true); } };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);
  const fileInput = useRef<HTMLInputElement>(null);
  /** Reads the saved lists and settings (after mount: the server render has no browser storage). */
  const reread = () => {
    const stored = loadBasis();
    if (stored) { setAssumptions(stored.assumptions); setBasis(stored.basis); }
    setBasisLoaded(true);
    listEdit.set(loadLoadList("pmcc"));
    imccEdit.set(loadLoadList("imcc"));
    let v: { auto?: boolean; acb?: number; v?: number } = {};
    try { v = JSON.parse(kept(IMCC_KEY) ?? "null") ?? {}; } catch { /* defaults */ }
    const i = sanitizeImccSettings(v);
    setAutoFeedersState(v.auto !== false); setIncomerAcbState(i.inc ?? DEFAULT_INCOMER_ACB_A); setOwnState((i.own ?? {}) as Record<number, number>);
    setAcbMaxLoadingState(i.acb === undefined || (v.v === undefined && i.acb === 0.9) /* the old default, not a choice */ ? DEFAULT_ACB_MAX_LOADING : i.acb);
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { reread(); void startPlant(viewer); }, []);
  // Another panel was opened, or another tab changed the open one: the pages start again with its data.
  const plant = usePlant();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (plant.turn > 0) { reread(); setStatus({ kind: "idle" }); setRefused({}); setIntakeNotice(""); } }, [plant.turn]);
  // A file dropped beside a drop area must not make the browser leave the app.
  useEffect(() => {
    const f = (e: DragEvent) => { if (e.dataTransfer?.types.includes("Files") && !e.defaultPrevented) { e.preventDefault(); e.dataTransfer.dropEffect = "none"; } };
    window.addEventListener("dragover", f); window.addEventListener("drop", f);
    return () => { window.removeEventListener("dragover", f); window.removeEventListener("drop", f); };
  }, []);
  const persistImcc = (o: { auto?: boolean; acb?: number; inc?: number; own?: Record<number, number> }) => {
    keep(IMCC_KEY, JSON.stringify({ auto: autoFeeders, acb: acbMaxLoading, inc: incomerAcbA, own: ownAcbA, ...o, v: 2 }));
  };
  const setAutoFeeders = (on: boolean) => { setAutoFeedersState(on); persistImcc({ auto: on }); };
  const setAcbMaxLoading = (v: number) => { setAcbMaxLoadingState(v); persistImcc({ acb: v }); };
  const setIncomerAcbA = (v: number, all = false) => { setIncomerAcbState(v); if (all) setOwnState({}); persistImcc({ inc: v, ...(all ? { own: {} } : {}) }); };
  const setOwnAcbA = (imcc: number, v: number | undefined) => { const own = { ...ownAcbA }; if (v === undefined) delete own[imcc]; else own[imcc] = v; setOwnState(own); persistImcc({ own }); };
  /** Another IMCC list: the ratings of single IMCCs belonged to the old one. */
  const forgetOwnAcb = () => { setOwnState({}); persistImcc({ own: {} }); };
  // The IMCC design is computed here so that a list added anywhere (sidebar or IMCC tab) is designed and linked at once.
  // The other IMCC lists of the ECR count too: they come before or after it in the numbering, and the open PMCC may feed them.
  const { project, ecr, pmcc: openPmcc, imcc: openImcc } = here(plant);
  const designs = useMemo(() => {
    const live = { id: openImcc?.id ?? "", tag: openImcc?.tag ?? "", list: imccList, acb: acbMaxLoading, inc: incomerAcbA, own: ownAcbA };
    return designEcr(openImcc && ecr ? ecr.imccs.map((p) => (p.id === openImcc.id ? live : p)) : [live], assumptions);
  }, [ecr?.imccs, openImcc?.id, openImcc?.tag, imccList, assumptions, acbMaxLoading, incomerAcbA, ownAcbA]); // eslint-disable-line react-hooks/exhaustive-deps
  const mine = designs.find((d) => d.panel.id === (openImcc?.id ?? ""));
  const imccDesign = mine?.set ?? null;
  const allFeeders = useMemo(() => ecrFeeders({ pmccs: ecr?.pmccs ?? [], feeds: ecr?.feeds ?? {} }, designs), [ecr?.pmccs, ecr?.feeds, designs]); // eslint-disable-line react-hooks/exhaustive-deps
  const imccFeeders = useMemo<readonly ImccFeederRow[]>(() => allFeeders.filter((f) => f.panel === (openImcc?.id ?? "")), [allFeeders, openImcc?.id]);
  const feederText = JSON.stringify(allFeeders.filter((f) => f.pmcc === openPmcc?.id)); // same rows, same object: nothing is calculated again
  const pmccFeeders = useMemo<readonly ImccFeederRow[]>(() => JSON.parse(feederText), [feederText]);
  const otherPmcc = useCallback<Shell["otherPmcc"]>((n, inc) => { const id = allFeeders.find((f) => f.panel === openImcc?.id && f.index === n && f.incomer === inc)?.pmcc; return id === openPmcc?.id ? undefined : ecr?.pmccs.find((p) => p.id === id)?.tag; }, [allFeeders, openImcc?.id, openPmcc?.id, ecr?.pmccs]); // eslint-disable-line react-hooks/exhaustive-deps
  const imccError = mine?.errors.join(" ") ?? "";
  // Switch ON: the IMCC incomer feeders are rows of the load list (transformer sizing, MCC and BOM see them). OFF: nothing changes.
  const loadList = useMemo<StoredLoadList | null>(
    () => (rawList && autoFeeders && pmccFeeders.length ? { ...rawList, sheet: appendFeedersToSheet(rawList.sheet, pmccFeeders) } : rawList),
    [rawList, autoFeeders, pmccFeeders],
  );
  const loadListRef = useRef(loadList);
  loadListRef.current = loadList;
  const assumptionsRef = useRef(assumptions);
  assumptionsRef.current = assumptions;
  const router = useRouter();
  // The badges may follow a moment later: typing in the load list must not wait for them.
  const lateList = useDeferredValue(loadList);
  const sld = useSldModel({ loadList: lateList, assumptions, basis, enabled: (view !== "classic" || pathname === "/imcc") && !viewer, refreshKey: pathname });

  const generate = useCallback<Shell["generate"]>(async () => {
    const list = loadListRef.current ?? loadLoadList("pmcc");
    if (!list) {
      setStatus({ kind: "no-list" });
      return;
    }
    setStatus({ kind: "busy" });
    try {
      const { mccWorkbookBuffer } = await import("@/core/mcc-workbook");
      const { buffer, rows, missing } = await mccWorkbookBuffer(list.sheet, list.fileName, assumptionsRef.current);
      const name = `MCC_Load_List_Breaker_Selection_${stamp()}.xlsx`;
      download(buffer, name);
      setStatus({ kind: "done", name, rows, missing });
    } catch (e) {
      setStatus({ kind: "error", message: (e as Error).message });
    }
  }, []);

  async function intake(files: File[], opts: { confirmed?: boolean; as?: ListKind } = {}) {
    setLoadError(""); setIntakeNotice(""); setRefused({});
    if (files.length === 0) return;
    const as = files.length === 1 ? opts.as : undefined; // two files dropped together go by their names
    if (as) {
      const name = files[0].name, byName = classifyFile(name);
      if (!/\.xlsx$/i.test(name)) { setRefused({ [as]: { file: name, text: "Not loaded: please use an Excel .xlsx file." } }); return; }
      if (byName && byName.toLowerCase() !== as && !window.confirm(`By its name "${name}" is a ${byName} load list.\n\nLoad it as the ${as.toUpperCase()} list?`)) return;
    }
    const plan = as ? { pmcc: as === "pmcc" ? 0 : undefined, imcc: as === "imcc" ? 0 : undefined, errors: [], needsConfirmation: false } : planIntake(files.map((f) => f.name));
    if (plan.errors.length) { setLoadError(plan.errors.join(" ")); return; }
    if (plan.needsConfirmation && !opts.confirmed) {
      const ok = window.confirm(
        `Both a PMCC and an IMCC file were dropped:\n\n  PMCC: ${files[plan.pmcc!].name}\n  IMCC: ${files[plan.imcc!].name}\n\nProcess both? The PMCC file goes to the PMCC design (transformer sizing, MCC, BOM) and the IMCC file to the IMCC design.`,
      );
      if (!ok) return;
    }
    if (((plan.pmcc !== undefined && rawList?.edited) || (plan.imcc !== undefined && imccList?.edited)) && !window.confirm("A load list was changed in the app. Replace it with the new file? The changes are lost unless you downloaded the list.")) return;
    if (project?.practice && !files.every((f) => isSample(f.name))) {
      if (!window.confirm("The practice project is open.\n\nOK: the file goes into a new project of its own.\nCancel: nothing is loaded.")) return;
      openPlant(null);
    }
    const lines: string[] = [];
    try {
      for (const kind of ["pmcc", "imcc"] as const) {
        const at = plan[kind];
        if (at === undefined) continue;
        const f = files[at], { sheet, error } = await readListFile(f, kind); // the list in use stays when the new file cannot be read
        if (error && as) { setRefused({ [kind]: { file: f.name, text: `Not loaded. ${error}`, sheet } }); return; }
        if (error) throw new Error(`${kind.toUpperCase()} file "${f.name}": ${error}`);
        if (kind === "imcc") forgetOwnAcb();
        saveLoadList(kind, { fileName: f.name, sheet });
        (kind === "pmcc" ? listEdit : imccEdit).set({ fileName: f.name, sheet });
        if (kind === "pmcc") setStatus({ kind: "idle" });
        lines.push(`${kind.toUpperCase()}: ${f.name}`);
      }
      setIntakeNotice(lines.join(" · "));
    } catch (e) {
      const text = `Could not read the file: ${(e as Error).message}`;
      if (as) setRefused({ [as]: { file: files[0].name, text } }); else setLoadError(text);
      if (lines.length) setIntakeNotice(lines.join(" · "));
    }
  }

  /** Loads the two sample files (PMCC and IMCC) and shows the output: the transformer sizing with the IMCC incomers (switch permitting). */
  async function useSamples() {
    setLoadError("");
    try {
      const names = ["PMCC_sample_load_list.xlsx", "IMCC_sample_load_list.xlsx"];
      const files = await Promise.all(names.map(async (n) => {
        const res = await fetch(`${window.location.origin}/${n}`);
        if (!res.ok) throw new Error(`could not load ${n} (${res.status})`);
        return new File([await res.blob()], n, { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
      }));
      await startPlant(false);
      openPractice();
      await intake(files, { confirmed: true }); // the click is the confirmation
      router.push("/transformers");
    } catch (e) {
      setLoadError(`Could not load the sample files: ${(e as Error).message}`);
    }
  }

  const onMccClick = () => {
    router.push("/mcc-load-list");
    void generate();
  };

  const onExport = (id: string) => {
    if (id === "sld-pdf" || id === "breaker" || id === "load" || id === "equipment") {
      setExportRequest(id);
      if (pathname !== "/sld") router.push("/sld");
    } else if (id === "mcc") { router.push("/mcc-load-list"); void generate(); }
    else if (id === "transformers" || id === "bom" || id === "imcc") { setPendingDownload(id); router.push(`/${id}`); }
  };
  const goTo = (href: string) => router.push(href);

  const ctx = useMemo(() => ({ reread, status, generate, assumptions, setAssumptions, basis, setBasis, loadList, loadError, imccFeeders, pmccFeeders, otherPmcc, imccList, imccDesign, imccError, intake, refused, intakeNotice, autoFeeders, setAutoFeeders, acbMaxLoading, setAcbMaxLoading, incomerAcbA, setIncomerAcbA, ownAcbA, setOwnAcbA, pendingDownload, clearDownload: () => setPendingDownload(null), view, setView, exportRequest, clearExport: () => setExportRequest(null), sldModel: sld.model, listEdit, imccEdit, startList }), [rawList, imccList, listEdit.canUndo, listEdit.canRedo, imccEdit.canUndo, imccEdit.canRedo, view, exportRequest, sld.model, status, generate, assumptions, basis, loadList, loadError, imccFeeders, pmccFeeders, otherPmcc, imccList, imccDesign, imccError, intakeNotice, refused, autoFeeders, acbMaxLoading, incomerAcbA, ownAcbA, pendingDownload]); // eslint-disable-line react-hooks/exhaustive-deps
  // Sidebar tabs: pastel, with a coloured bar on the active one.
  const tab = (active: boolean, activeBg: string, bar = "#B8AE96", idleBg = "transparent") => ({
    display: "flex", alignItems: "center", gap: 10, padding: "6px 8px", borderRadius: 8, textDecoration: "none", color: "#222",
    background: active ? activeBg : idleBg, cursor: "pointer", border: "none", borderLeft: `4px solid ${active ? bar : "transparent"}`,
    font: "inherit", width: "100%", textAlign: "left" as const, marginBottom: 2, fontWeight: active ? 600 : 400, boxSizing: "border-box" as const,
  });
  const heading = { fontSize: 11, letterSpacing: 0.6, textTransform: "uppercase" as const, color: "#7a6f58", padding: "8px 6px 2px" };

  const inputBox = (
    <>
      <div style={heading}>Input files</div>
      <div
        role="button" tabIndex={0} title="Drop a PMCC and/or an IMCC load list (.xlsx). The file name must start with PMCC or IMCC."
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => { e.preventDefault(); setDragging(false); void intake(Array.from(e.dataTransfer.files)); }}
        onClick={() => fileInput.current?.click()}
        onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") fileInput.current?.click(); }}
        style={{
          border: "2px dashed #C9BC9E", borderRadius: 8, padding: "5px 6px", textAlign: "center", cursor: "pointer",
          fontSize: 13, marginBottom: 6, overflowWrap: "anywhere", background: dragging ? "#D5EFDD" : "#FFFDF7", color: "#222",
        }}
      >
              <div>PMCC: {loadList ? <><b>{loadList.fileName}</b>{loadList.edited ? " (changed)" : ""}</> : "none"}</div>
              <div>IMCC: {imccList ? <><b>{imccList.fileName}</b>{imccList.edited ? " (changed)" : ""}</> : "none"}</div>
              <div style={{ opacity: 0.75 }}>Drop or click to add or replace{openPmcc || openImcc ? ` in ${[openPmcc?.tag, openImcc?.tag].filter(Boolean).join(" / ")}` : ""} (name starts with PMCC or IMCC)</div>
        <input ref={fileInput} type="file" accept=".xlsx" multiple hidden onChange={(e) => { void intake(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
      </div>
      {loadError && <div role="alert" style={{ color: "#b3261e", fontSize: 13, padding: "0 4px 6px" }}>{loadError}</div>}
      <button type="button" onClick={() => void useSamples()} title="Opens the practice project with the PMCC and IMCC sample files. It is kept apart from your projects." style={{ ...tab(false, "#DDEBFA"), justifyContent: "center", border: "1px solid #B9D2EE", fontSize: 13 }}>
        <span aria-hidden>▶</span><span><b>Use sample files</b> (practice)</span>
      </button>
        <div style={{ fontSize: 12, padding: "4px 6px 0" }}>
          Samples:{" "}
          <a href="/PMCC_sample_load_list.xlsx" download>PMCC</a> · <a href="/IMCC_sample_load_list.xlsx" download>IMCC</a>
          {(rawList || imccList) && <> · <button type="button" onClick={clearLists} title="Remove both load lists from this browser" style={{ border: "none", background: "none", padding: 0, font: "inherit", color: "#b3261e", textDecoration: "underline", cursor: "pointer" }}>Clear lists</button></>}
        </div>

    </>
  );

  // Same values as the defaults? (key order does not matter: the saved copy is re-built when it is read back)
  const canon = (v: unknown) => JSON.stringify(v, (_k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));
  const isDefaultBasis = canon(basis) === canon(DEFAULT_DESIGN_BASIS) && canon(assumptions) === canon(DEFAULT_MCC_ASSUMPTIONS);
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
  const badges: Record<string, Badge | undefined> = {
    "/design-basis": isDefaultBasis ? { text: "defaults", tone: "mute" } : { text: "edited", tone: "ok" },
    "/transformers": sld.model ? { text: plural(sld.model.sets.length, "set"), tone: "ok" } : undefined,
    "/imcc": imccList ? { text: plural(imccFeeders.length, "incomer"), tone: "ok" } : undefined,
    "/load-flow": { text: "draft", tone: "mute" },
  };
  const CALC_PAGES = ["/transformers", "/imcc", "/mcc-load-list", "/sld", "/bom"];
  const hasData = pathname === "/imcc" ? !!imccList : !!loadList;
  const crumbChips: { text: string; tone: Badge["tone"] }[] = [
    { text: "preliminary", tone: "mute" },
    ...(CALC_PAGES.includes(pathname) ? [hasData ? { text: "calculated", tone: "ok" as const } : { text: "no data", tone: "warn" as const }] : []),
  ];
  const modern = view !== "classic";
  // A message in the sidebar must be seen, also when the sidebar is not pinned.
  useEffect(() => { if (loadError || status.kind === "error" || status.kind === "no-list") setPeek(true); }, [loadError, status]);
  useEffect(() => setPeek(false), [pathname]);
  // The SLD editor fills the window; its own panels need the room, so the main sidebar starts as icons there.
  const isEditor = pathname === "/editor";
  const wide = !["/dashboard", "/load-flow", "/format/pmcc", "/format/imcc"].includes(pathname); // text pages keep a readable line length
  // View B and the editor start without the sidebar; a narrow screen has no room to pin it.
  const pinned = !narrow && (isEditor ? navPins.editor ?? false : navPins.main ?? view !== "b");
  const pin = (on: boolean) => { const v = { ...navPins, [isEditor ? "editor" : "main"]: on }; setNavPins(v); try { localStorage.setItem(NAV_KEY, JSON.stringify(v)); } catch { /* ignore */ } };

  const gate = !plant.ready || plant.login || (!!plant.token && plant.mode === "database");
  if (viewer) return <ShellContext.Provider value={ctx}>{gate ? <Gate key={plant.token} viewer /> : children}</ShellContext.Provider>;
  return (
    <ShellContext.Provider value={ctx}>
      <div style={{ display: "flex", flexDirection: "column", ...(isEditor ? { height: "100dvh" } : { minHeight: "100vh" }) }}>
      <TopBar
        view={view} setView={setView} pmcc={loadList?.fileName ? (rawList?.fileName ?? loadList.fileName) : undefined} imcc={imccList?.fileName}
        onSearch={() => setPaletteOpen(true)} onExport={onExport} hasList={!!loadList} hasImcc={!!imccList}
        place={ecr ? <PlaceBar /> : undefined} page={pageOf(pathname)} chips={crumbChips} navShown={pinned || peek} onPeek={() => { if (!pinned) setPeek(true); }} onUnpin={pinned ? () => { pin(false); setPeek(false); } : undefined}
      />
      <div style={{ display: "flex", flex: 1, minHeight: 0 }}>
        <SideNav pinned={pinned} peek={peek} setPeek={setPeek} canPin={!narrow} setPinned={(on) => { pin(on); setPeek(!on); }}>
        {modern && (
          <GuidedSidebar pathname={pathname} tree={<ProjectTree />} inputBox={inputBox} badges={badges} autoFeeders={autoFeeders} setAutoFeeders={setAutoFeeders} />
        )}
        {!modern && <>
          <ProjectTree />
          {inputBox}
          <div style={heading}>General</div>
          <Link href="/dashboard" style={tab(pathname === "/dashboard", "#E6E1D6")} title="Load list files and the method of the calculations"><span aria-hidden>🏠</span><span>Dashboard</span></Link>

          <Link href="/load-list" style={tab(pathname === "/load-list", PMCC_ACTIVE, PMCC_BAR)} title="Load list: type, paste and change the PMCC and IMCC loads in a sheet" aria-current={pathname === "/load-list" ? "page" : undefined}><span aria-hidden>🧾</span><span>Load list</span></Link>
          <Link href="/equipment" style={tab(pathname === "/equipment", PMCC_ACTIVE, PMCC_BAR)} title="Equipment data of the ECR: transformers, PMCC, IMCC and the panels of the layout" aria-current={pathname === "/equipment" ? "page" : undefined}><span aria-hidden>🗂️</span><span>Equipment</span></Link>
          <Link href="/connections" style={tab(pathname === "/connections", PMCC_ACTIVE, PMCC_BAR)} title="Connections: what supplies an item, what it supplies, and what is lost when it is switched off" aria-current={pathname === "/connections" ? "page" : undefined}><span aria-hidden>🔗</span><span>Connections</span></Link>
          <Link href="/library" style={tab(pathname === "/library", PMCC_ACTIVE, PMCC_BAR)} title="Library: your standard equipment, the same for all projects" aria-current={pathname === "/library" ? "page" : undefined}><span aria-hidden>📚</span><span>Library</span></Link>

          <div style={heading}>PMCC design</div>
          {PMCC_TABS.map((i) => (
            <Link key={i.href} href={i.href} onClick={() => setPendingDownload("transformers")} style={tab(pathname === i.href, PMCC_ACTIVE, PMCC_BAR)} title={`${i.label}: click to open and download its Excel report`} aria-current={pathname === i.href ? "page" : undefined}>
              <span aria-hidden>{i.icon}</span><span>{i.label}</span>
            </Link>
          ))}
          <button
            type="button" onClick={onMccClick} title={MCC_TIP} aria-label="MCC Load List / Breaker Selection"
            style={tab(pathname === "/mcc-load-list", PMCC_ACTIVE, PMCC_BAR)}
          >
            <span aria-hidden>🗄️</span><span>MCC Load List / Breaker Selection</span>
          </button>
          <Link href="/sld" style={tab(pathname === "/sld", PMCC_ACTIVE, PMCC_BAR)} title="Single-line diagram of each set of transformers (one set per page, PDF download)" aria-current={pathname === "/sld" ? "page" : undefined}>
            <span aria-hidden>📐</span><span>SLD</span>
          </Link>
          <Link href="/editor" style={tab(pathname === "/editor", PMCC_ACTIVE, PMCC_BAR)} title="SLD editor: draw, connect and save your own single-line diagrams" aria-current={pathname === "/editor" ? "page" : undefined}>
            <span aria-hidden>✏️</span><span>SLD editor</span>
          </Link>
          <Link href="/design-basis" style={tab(pathname === "/design-basis", PMCC_ACTIVE, PMCC_BAR)} title="Design basis: the central values of the 415 V design (voltage, efficiency, pf, multipliers, starting currents, thresholds, CT, incomer rule)" aria-current={pathname === "/design-basis" ? "page" : undefined}>
            <span aria-hidden>⚙️</span><span>Design basis</span>
          </Link>
          <Link href="/bom" onClick={() => setPendingDownload("bom")} style={tab(pathname === "/bom", PMCC_ACTIVE, PMCC_BAR)} title="BOM: click to open and download its Excel" aria-current={pathname === "/bom" ? "page" : undefined}>
            <span aria-hidden>📋</span><span>BOM</span>
          </Link>

          <div style={heading}>IMCC design</div>
          <Link href="/imcc" onClick={() => setPendingDownload("imcc")} style={tab(pathname === "/imcc", IMCC_ACTIVE, IMCC_BAR, IMCC_IDLE)} title="IMCC Design: click to open and download its Excel" aria-current={pathname === "/imcc" ? "page" : undefined}>
            <span aria-hidden>🧩</span><span>IMCC Design</span>
          </Link>
          <button
            type="button" role="switch" aria-checked={autoFeeders} onClick={() => setAutoFeeders(!autoFeeders)}
            title={`Automatic PMCC feeders: ${autoFeeders ? "ON" : "OFF"}. ON: each IMCC incomer becomes an outgoing feeder of the PMCC load list (transformer sizing is recalculated). OFF: the IMCC design is independent. Click to switch.`}
            style={{ ...tab(false, IMCC_ACTIVE, IMCC_BAR, IMCC_IDLE), fontSize: 13, marginTop: 4 }}
          >
            <span className="blink" aria-hidden style={{ width: 14, height: 14, borderRadius: 7, flexShrink: 0, background: autoFeeders ? "#43a047" : "#e53935", boxShadow: `0 0 6px ${autoFeeders ? "#43a047" : "#e53935"}` }} />
            <span className="blink">Automatic PMCC feeders: <b>{autoFeeders ? "ON" : "OFF"}</b></span>
          </button>

          <div style={heading}>Input formats</div>
          <Link href="/format/pmcc" style={tab(pathname === "/format/pmcc", PMCC_ACTIVE, PMCC_BAR)} title="The PMCC load list format"><span aria-hidden>📄</span><span>PMCC input format</span></Link>
          <Link href="/format/imcc" style={tab(pathname === "/format/imcc", IMCC_ACTIVE, IMCC_BAR, IMCC_IDLE)} title="The IMCC load list format"><span aria-hidden>📄</span><span>IMCC input format</span></Link>

          <div style={heading}>Analysis</div>
          <Link href="/load-flow" style={tab(pathname === "/load-flow", "#E6E1D6")} title="Load flow"><span aria-hidden>⚡</span><span>Load flow</span></Link>

          <div aria-live="polite" style={{ fontSize: 13, padding: "6px 10px", overflowWrap: "anywhere" }}>
            {status.kind === "busy" && "Generating workbook…"}
            {status.kind === "done" && `✔ ${status.name} downloaded`}
            {status.kind === "no-list" && "No load list yet: add one at the top of this sidebar."}
            {status.kind === "error" && <span role="alert" style={{ color: "#b3261e" }}>Could not generate: {status.message}</span>}
          </div>
        </>}
        </SideNav>
        {isEditor ? <div style={{ flex: 1, minWidth: 0, position: "relative" }}>{plant.ready && children}</div> : <div style={{ flex: 1, minWidth: 0, padding: "6px 10px", overflowX: modern ? "auto" : undefined }}>{/* a wide table scrolls here, not the whole page */}
          <div style={{ maxWidth: wide ? "none" : 1100, margin: "0 auto" }}>
            {plant.error && pathname !== "/" && <p role="alert" style={{ background: "#FBE3E1", color: "#222", padding: "4px 10px", borderRadius: 6, margin: "0 0 6px" }}>{plant.error}</p>}
            {plant.ready && <Fragment key={plant.turn}>{children}</Fragment>}
          </div>
        </div>}
      </div>
      </div>
      {gate && <Gate key={plant.token} viewer={false} />}
      {paletteOpen && <Palette onClose={() => setPaletteOpen(false)} onGo={goTo} onExport={onExport} hasList={!!loadList} hasImcc={!!imccList} />}
    </ShellContext.Provider>
  );
}
