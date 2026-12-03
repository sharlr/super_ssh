const hosts = [
  { name: "Production gateway", address: "10.0.0.10", user: "admin", group: "Production", status: "Not connected" },
  { name: "Database node", address: "10.0.0.21", user: "deploy", group: "Production", status: "Not connected" },
  { name: "Staging server", address: "192.168.1.40", user: "ubuntu", group: "Staging", status: "Not connected" },
];

export default function Home() {
  return <main style={{ minHeight: "100vh", display: "grid", gridTemplateColumns: "250px 1fr" }}>
    <aside style={{ background: "#0e1729", borderRight: "1px solid var(--line)", padding: 24 }}>
      <div style={{ fontSize: 12, letterSpacing: 2, color: "var(--accent)", fontWeight: 800 }}>SSH CLOUD</div>
      <h2 style={{ margin: "8px 0 32px", fontSize: 20 }}>Manager</h2>
      {["Overview", "Hosts", "Identities", "Snippets", "Port forwarding", "Activity log", "Settings"].map((item, i) => <div key={item} style={{ padding: "11px 12px", marginBottom: 4, borderRadius: 8, background: i === 1 ? "#1c3150" : "transparent", color: i === 1 ? "#fff" : "var(--muted)" }}>{item}</div>)}
      <div style={{ position: "absolute", bottom: 24, color: "var(--muted)", fontSize: 12 }}>Self-hosted workspace · Foundation</div>
    </aside>
    <section style={{ padding: "36px clamp(20px, 4vw, 56px)" }}>
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 20, flexWrap: "wrap" }}>
        <div><div style={{ color: "var(--muted)", fontSize: 13 }}>WORKSPACE / CONNECTIONS</div><h1 style={{ fontSize: 30, margin: "8px 0" }}>Hosts</h1><p style={{ color: "var(--muted)", margin: 0 }}>Your saved SSH destinations, organized in one place.</p></div>
        <button disabled style={{ border: 0, borderRadius: 9, padding: "12px 18px", background: "#245b91", color: "#dceeff", opacity: .8 }}>＋ Add host · coming next</button>
      </header>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(170px,1fr))", gap: 14, margin: "32px 0" }}>
        {[["Saved hosts", "03"], ["Active sessions", "00"], ["Identities", "00"], ["Groups", "02"]].map(([label, value]) => <div key={label} style={{ background: "var(--panel)", border: "1px solid var(--line)", borderRadius: 12, padding: 18 }}><div style={{ color: "var(--muted)", fontSize: 13 }}>{label}</div><div style={{ fontSize: 28, fontWeight: 700, marginTop: 8 }}>{value}</div></div>)}
      </div>
      <div style={{ border: "1px solid var(--line)", borderRadius: 14, overflow: "hidden", background: "var(--panel)" }}>
        <div style={{ padding: 18, borderBottom: "1px solid var(--line)", fontWeight: 650 }}>All hosts <span style={{ color: "var(--muted)", fontWeight: 400 }}>· sample layout</span></div>
        {hosts.map(host => <div key={host.name} style={{ display: "grid", gridTemplateColumns: "minmax(180px,1.4fr) minmax(150px,1fr) minmax(90px,.6fr) minmax(120px,.8fr)", gap: 16, padding: 18, borderBottom: "1px solid var(--line)", alignItems: "center" }}>
          <div><div style={{ fontWeight: 650 }}>{host.name}</div><div style={{ color: "var(--muted)", fontSize: 13, marginTop: 4 }}>{host.user}@{host.address}</div></div>
          <div style={{ color: "var(--muted)", fontSize: 13 }}>{host.group}</div><div style={{ color: "#e8b96a", fontSize: 12 }}>● {host.status}</div><div><button disabled style={{ background: "#1b2b43", color: "#8094b2", border: "1px solid var(--line)", padding: "8px 12px", borderRadius: 7 }}>Connect later</button></div>
        </div>)}
      </div>
      <p style={{ color: "var(--muted)", fontSize: 12, marginTop: 20 }}>Foundation preview only. No SSH credentials are stored and no remote connections are attempted yet.</p>
    </section>
  </main>;
}
