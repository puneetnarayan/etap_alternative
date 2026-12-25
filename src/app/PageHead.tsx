import type { ReactNode } from "react";

/** One line at the top of a page: its title, a short note that must stay visible, and the explanation, which opens on a click. */
export default function PageHead({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <details style={{ margin: "0 0 4px" }}>
      <summary style={{ cursor: "pointer" }} title="Click to read what this page does">
        <h1 style={{ display: "inline", margin: 0 }}>{title}</h1>
        {note && <span style={{ fontSize: 12.5, color: "#8a5a00", marginLeft: 10 }}>{note}</span>}
        <span style={{ fontSize: 12.5, color: "#2f6fb0", marginLeft: 10 }}>About this page</span>
      </summary>
      <p style={{ maxWidth: 1100 }}>{children}</p>
    </details>
  );
}
