import { MapPin, Grid, Shield, User } from "lucide-react";

const TAB_ITEMS = [
  { k: "map",      icon: <MapPin size={22}/>,  label: "Mapa" },
  { k: "parcelas", icon: <Grid size={22}/>,    label: "Parcelas" },
  { k: "admin",    icon: <Shield size={22}/>,  label: "Admin" },
  { k: "profile",  icon: <User size={22}/>,    label: "Perfil" },
];

export function Tabs({ page, go }) {
  return (
    <div className="tab-bar" style={{ paddingTop: 4 }}>
      {TAB_ITEMS.map(x => (
        <button
          key={x.k}
          className={`tab-btn${page === x.k ? " on" : ""}`}
          onClick={() => go(x.k)}
        >
          <div style={{
            width: 42, height: 34, borderRadius: 10, display: "flex",
            alignItems: "center", justifyContent: "center",
            background: page === x.k ? "rgba(0,77,110,.25)" : "transparent",
            transition: "background .15s",
          }}>
            {x.icon}
          </div>
          <span style={{ fontSize: 11 }}>{x.label}</span>
        </button>
      ))}
    </div>
  );
}
