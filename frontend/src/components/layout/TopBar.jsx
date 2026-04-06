import { Menu, Leaf } from "lucide-react";
import { T } from "../../tokens/theme";

const PAGE_LABELS = {
  map:      "Mapa General",
  parcelas: "Mis Parcelas",
  admin:    "Administración",
  profile:  "Mi Perfil",
};

export function TopBar({ page, go, onMenu, mob }) {
  return (
    <div style={{ height: 48, background: T.surf, borderBottom: `1px solid ${T.border}`, display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 14px", flexShrink: 0, zIndex: 40 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        {mob && (
          <button onClick={onMenu} style={{ background: "none", border: "none", color: T.muted, cursor: "pointer", display: "flex", marginRight: 2 }}>
            <Menu size={19}/>
          </button>
        )}
        <Leaf size={14} color="#b5c24a"/>
        <span className="j" style={{ color: T.text, fontWeight: 800, fontSize: 14 }}>MILPA MAYA</span>
        {!mob && <span className="j" style={{ color: T.muted, fontSize: 11, marginLeft: 6 }}>Sistema de Gestión de Riego Solar</span>}
      </div>

      {!mob ? (
        <div style={{ display: "flex", alignItems: "center", gap: 2 }}>
          {Object.entries(PAGE_LABELS).map(([k, label]) => (
            <button
              key={k}
              onClick={() => go(k)}
              className="j"
              style={{
                background: page === k ? "rgba(0,77,110,.2)" : "none",
                border: "none",
                color: page === k ? "#5ec8f2" : T.muted,
                cursor: "pointer",
                fontSize: 12, fontWeight: 600,
                padding: "5px 10px", borderRadius: 7,
                transition: "all .15s",
              }}
            >
              {label}
            </button>
          ))}
        </div>
      ) : (
        <span className="j" style={{ color: T.muted, fontSize: 12, fontWeight: 700 }}>
          {PAGE_LABELS[page] || ""}
        </span>
      )}
    </div>
  );
}
