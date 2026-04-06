export function VisualSelect({ options, value, onChange }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: `repeat(${Math.min(options.length, 2)}, 1fr)`, gap: 9 }}>
      {options.map(o => (
        <button
          key={o.k}
          onClick={() => onChange(o.k)}
          style={{
            display: "flex", flexDirection: "column", alignItems: "center", gap: 7,
            padding: "14px 10px", borderRadius: 12, cursor: "pointer", transition: "all .18s",
            border: `2px solid ${value === o.k ? o.color : "transparent"}`,
            background: value === o.k ? `${o.color}18` : "rgba(0,0,0,.25)",
            outline: "none",
          }}
        >
          {o.icon}
          <div style={{ textAlign: "center" }}>
            <div className="j" style={{ fontSize: 13, fontWeight: 700, color: value === o.k ? o.color : "rgba(255,255,255,.8)", lineHeight: 1.2 }}>
              {o.label}
            </div>
            {o.sub && (
              <div className="j" style={{ fontSize: 10, color: "rgba(255,255,255,.4)", marginTop: 2, whiteSpace: "pre-line", lineHeight: 1.3 }}>
                {o.sub}
              </div>
            )}
          </div>
        </button>
      ))}
    </div>
  );
}
