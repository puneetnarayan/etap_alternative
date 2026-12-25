"use client";

import { useState } from "react";
import { logIn, start, usePlant } from "./store";

/** Until the projects are read: the password, the reason why it does not work, or a short wait. */
export default function Gate({ viewer }: { viewer: boolean }) {
  const st = usePlant();
  const [password, setPassword] = useState(""), [busy, setBusy] = useState(false), [bad, setBad] = useState("");
  const box = { background: "#fff", color: "#222", borderRadius: 12, padding: "22px 24px", width: "min(360px, 100%)", boxSizing: "border-box" as const, boxShadow: "0 8px 26px rgba(0,0,0,.18)", fontSize: 14 };
  return (
    <main style={{ position: "fixed", inset: 0, zIndex: 60, background: "#F1F4F8", display: "grid", placeItems: "center", padding: 12 }}>
      {st.login ? (
        <form style={box} onSubmit={async (e) => { e.preventDefault(); setBusy(true); setBad(""); const no = await logIn(password); setBusy(false); setBad(no); if (!no) setPassword(""); }}>
          <h1 style={{ margin: "0 0 4px", fontSize: 20 }}>⚡ Open Power Design</h1>
          <p style={{ margin: "0 0 14px", color: "#555" }}>{st.ready ? "Please log in again. Your last changes are kept and saved after it." : "Projects are stored in the team database."}</p>
          <label style={{ display: "block" }}>Password
            <input type="password" autoFocus autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} style={{ display: "block", width: "100%", boxSizing: "border-box", padding: "7px 9px", marginTop: 3, fontSize: 15 }} />
          </label>
          <p role="alert" style={{ color: "#b3261e", minHeight: 20, margin: "6px 0" }}>{bad}</p>
          <button type="submit" disabled={busy || !password} style={{ width: "100%", padding: 7, background: busy || !password ? undefined : "#D5EFDD", fontSize: 15 }}>{busy ? "Checking…" : "Log in"}</button>
        </form>
      ) : st.failed ? (
        <div style={box} role="alert"><h1 style={{ margin: "0 0 6px", fontSize: 18 }}>The projects cannot be opened</h1><p>{st.failed}</p><button type="button" onClick={() => void start(viewer)}>Try again</button></div>
      ) : <p style={{ color: "#555" }}>Opening the projects…</p>}
    </main>
  );
}
