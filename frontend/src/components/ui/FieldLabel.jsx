import { T } from "../../tokens/theme";

export function FieldLabel({ icon, label, hint, color = "#5ec8f2" }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 9, marginBottom: 7 }}>
      <div style={{
        width: 30, height: 30, borderRadius: 8,
        background: `${color}18`, border: `1px solid ${color}30`,
        display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0,
      }}>
        {icon}
      </div>
      <div>
        <div className="j" style={{ fontSize: 13, fontWeight: 700, color: T.text, lineHeight: 1.1 }}>{label}</div>
        {hint && <div className="j" style={{ fontSize: 10, color: T.muted, marginTop: 1 }}>{hint}</div>}
      </div>
    </div>
  );
}
