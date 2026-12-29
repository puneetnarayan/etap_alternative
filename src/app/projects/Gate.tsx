"use client";

import { useEffect, useState, type FormEvent } from "react";
import { askReset, dropToken, logIn, start, usePlant } from "./store";

/** A password box with an eye in it: the password can be read only while the eye is kept pressed (mouse, finger, or space bar on it). */
function PasswordBox({ id, label, value, onChange, fresh, focus }: { id: string; label: string; value: string; onChange: (v: string) => void; fresh?: boolean; focus?: boolean }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (!show) return;
    const hide = () => setShow(false), ends = ["pointerup", "pointercancel", "blur"]; // also when let go outside the eye, or the window is left
    ends.forEach((e) => window.addEventListener(e, hide));
    return () => ends.forEach((e) => window.removeEventListener(e, hide));
  }, [show]);
  return (
    <div style={{ marginBottom: 8 }}>
      <label htmlFor={id}>{label}</label>
      <div style={{ position: "relative", marginTop: 3 }}>
        <input id={id} className="gate-pw" type={show ? "text" : "password"} autoFocus={focus} autoComplete={fresh ? "new-password" : "current-password"} autoCapitalize="none" autoCorrect="off" spellCheck={false} value={value} onChange={(e) => onChange(e.target.value)} style={{ display: "block", width: "100%", boxSizing: "border-box", padding: "7px 42px 7px 9px", fontSize: 15 }} />
        <button type="button" className="gate-eye flat" data-on={show} aria-label={`Keep pressed to see: ${label}`} title="Keep pressed to see the password"
          onPointerDown={(e) => { if (e.button === 0) { e.preventDefault(); setShow(true); } }} onContextMenu={(e) => e.preventDefault()}
          onKeyDown={(e) => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); setShow(true); } }} onKeyUp={() => setShow(false)} onBlur={() => setShow(false)}>
          <svg aria-hidden width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></svg>
        </button>
      </div>
    </div>
  );
}

/** Until the projects are read: the password, a new password (from a reset link), the reason why it does not work, or a short wait. */
export default function Gate({ viewer }: { viewer: boolean }) {
  const st = usePlant();
  const [password, setPassword] = useState(""), [again, setAgain] = useState(""), [busy, setBusy] = useState(false), [bad, setBad] = useState(""), [note, setNote] = useState("");
  const box = { color: "#222", padding: "22px 24px", width: "min(360px, 100%)", boxSizing: "border-box" as const, fontSize: 14 };
  const fresh = !!st.token, off = busy || !password || (fresh && !again);
  const clear = () => { setPassword(""); setAgain(""); setBad(""); setNote(""); };
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBad(""); setNote("");
    if (fresh && password.trim().length < 8) return setBad("The password needs at least 8 characters.");
    if (fresh && password.trim() !== again.trim()) return setBad("The two passwords are not the same.");
    setBusy(true); const no = await logIn(password, st.token || undefined); setBusy(false);
    if (no) setBad(no); else clear();
  };
  const ask = async () => {
    if (!window.confirm("Send a link for a new password to the owner's email address?")) return;
    setBad(""); setNote(""); setBusy(true); const no = await askReset(); setBusy(false);
    if (no) setBad(no); else setNote("The link was sent to the owner's email address. It works once, for 30 minutes.");
  };
  return (
    <main style={{ position: "fixed", inset: 0, zIndex: 60, display: "grid", placeItems: "center", padding: 12, ...(st.ready ? { background: "#edf2f8" } : {}) }}>
      {st.login || (fresh && st.ready) ? (
        <form className="glass-pop" style={box} onSubmit={submit}>
          <h1 style={{ margin: "0 0 4px", fontSize: 20 }}>⚡ Open Power Design</h1>
          <p style={{ margin: "0 0 14px", color: "#555" }}>{fresh ? "Choose a new password for the team. Everyone has to log in again with it." : st.ready ? "Please log in again. Your last changes are kept and saved after it." : "Projects are stored in the team database."}</p>
          <PasswordBox key={fresh ? "new" : "now"} id="gate-password" label={fresh ? "New password" : "Password"} value={password} onChange={setPassword} fresh={fresh} focus />
          {fresh && <PasswordBox id="gate-again" label="New password again" value={again} onChange={setAgain} fresh />}
          <p role="alert" style={{ color: "#b3261e", minHeight: note ? 0 : 20, margin: note ? 0 : "6px 0" }}>{bad}</p>
          {note && <p role="status" style={{ color: "#006300", margin: "6px 0" }}>{note}</p>}
          <button type="submit" disabled={off} style={{ width: "100%", padding: 7, background: off ? undefined : "#D5EFDD", fontSize: 15 }}>{busy ? "Please wait…" : fresh ? "Save and log in" : "Log in"}</button>
          {fresh ? <button type="button" disabled={busy} onClick={() => { clear(); dropToken(); }} style={{ width: "100%", padding: 5, marginTop: 8 }}>Cancel</button>
            : st.canReset && <button type="button" disabled={busy} onClick={() => void ask()} title="Sends a link to the owner's email address" style={{ width: "100%", padding: 5, marginTop: 8 }}>✉️ Reset password</button>}
        </form>
      ) : st.failed ? (
        <div className="glass-pop" style={box} role="alert"><h1 style={{ margin: "0 0 6px", fontSize: 18 }}>The projects cannot be opened</h1><p>{st.failed}</p><button type="button" onClick={() => void start(viewer)}>Try again</button></div>
      ) : <p style={{ color: "#555" }}>Opening the projects…</p>}
    </main>
  );
}
