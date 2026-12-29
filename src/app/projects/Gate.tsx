"use client";

import { useState } from "react";
import { logIn, start, usePlant } from "./store";

/** Until the projects are read: the password, the reason why it does not work, or a short wait. */
export default function Gate({ viewer }: { viewer: boolean }) {
  const st = usePlant();
  const [password, setPassword] = useState(""), [busy, setBusy] = useState(false), [bad, setBad] = useState(""), [show, setShow] = useState(false);
  const box = { color: "#222", padding: "22px 24px", width: "min(360px, 100%)", boxSizing: "border-box" as const, fontSize: 14 };
  return (
    <main style={{ position: "fixed", inset: 0, zIndex: 60, display: "grid", placeItems: "center", padding: 12 }}>
      {st.login ? (
        <form className="glass-pop" style={box} onSubmit={async (e) => { e.preventDefault(); setBusy(true); setBad(""); const no = await logIn(password); setBusy(false); setBad(no); if (!no) { setPassword(""); setShow(false); } }}>
          <h1 style={{ margin: "0 0 4px", fontSize: 20 }}>⚡ Open Power Design</h1>
          <p style={{ margin: "0 0 14px", color: "#555" }}>{st.ready ? "Please log in again. Your last changes are kept and saved after it." : "Projects are stored in the team database."}</p>
          <label htmlFor="gate-password">Password</label>
          <div style={{ display: "flex", gap: 6, marginTop: 3 }}>
            <input id="gate-password" className="gate-pw" type={show ? "text" : "password"} autoFocus autoComplete="current-password" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={password} onChange={(e) => setPassword(e.target.value)} style={{ flex: 1, minWidth: 0, boxSizing: "border-box", padding: "7px 9px", fontSize: 15 }} />
            <button type="button" aria-pressed={show} aria-controls="gate-password" title={show ? "Hide the password" : "Show the password"} onClick={() => setShow(!show)} style={{ whiteSpace: "nowrap", background: show ? "#B5EAD7" : undefined }}>👁 {show ? "Hide" : "Show"}</button>
          </div>
          <p role="alert" style={{ color: "#b3261e", minHeight: 20, margin: "6px 0" }}>{bad}</p>
          <button type="submit" disabled={busy || !password} style={{ width: "100%", padding: 7, background: busy || !password ? undefined : "#D5EFDD", fontSize: 15 }}>{busy ? "Checking…" : "Log in"}</button>
        </form>
      ) : st.failed ? (
        <div className="glass-pop" style={box} role="alert"><h1 style={{ margin: "0 0 6px", fontSize: 18 }}>The projects cannot be opened</h1><p>{st.failed}</p><button type="button" onClick={() => void start(viewer)}>Try again</button></div>
      ) : <p style={{ color: "#555" }}>Opening the projects…</p>}
    </main>
  );
}
