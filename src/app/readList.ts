import { readSheet } from "read-excel-file/universal";
import { parseImccLoadList, parseLoadSheet, type ListKind } from "@/core";

/** Reads a load list file. `error` says why it cannot be used; the sheet is then given for the header check. */
export async function readListFile(f: File, kind: ListKind): Promise<{ sheet: unknown[][]; error?: string }> {
  const sheet = (await readSheet(await f.arrayBuffer())).map((r) => [...r]) as unknown[][];
  const errors = kind === "pmcc" ? parseLoadSheet(sheet as never).errors : parseImccLoadList(sheet).errors;
  return errors.length ? { sheet, error: errors.join(" ") } : { sheet };
}
