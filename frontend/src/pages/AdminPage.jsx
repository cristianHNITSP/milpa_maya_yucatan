import {
  Shield, Bell, Users, Grid, Sun, Database, TrendingUp, TrendingDown,
  Settings, Filter, Plus, Edit2, Trash2,
} from "lucide-react";
import { T } from "../tokens/theme";
import { useWindowSize } from "../hooks/useWindowSize";

const STATS = [
  { icon: <Users size={16} color="#5ec8f2"/>,    bg: "rgba(0,77,110,.2)",     label: "Usuarios",     value: "2,543",  trend: "+12%", up: true  },
  { icon: <Grid size={16} color="#b8c240"/>,     bg: "rgba(93,99,24,.2)",     label: "Hectáreas",    value: "12,450", trend: "+5%",  up: true  },
  { icon: <Sun size={16} color="#ffc409"/>,      bg: "rgba(255,196,9,.15)",   label: "Sis. Solares", value: "856",    trend: "+8%",  up: true  },
  { icon: <Database size={16} color="#c084fc"/>, bg: "rgba(192,132,252,.1)",  label: "Uptime",       value: "98.2%",  trend: "-2%",  up: false },
];

const BAR_DATA = [40, 65, 50, 85, 70, 95, 60];
const DAY_LABELS = ["L", "M", "X", "J", "V", "S", "D"];

const USERS_DATA = [
  { initials: "JP", color: "#004D6E", name: "Juan Pérez",   email: "juan.perez@sigriego.mx",   role: "Técnico",     roleClass: "badge-primary", location: "Valladolid", online: true,  lastAct: "5 min" },
  { initials: "MA", color: "#5d6318", name: "María Aké",    email: "maria.ake@sigriego.mx",     role: "Agricultor",  roleClass: "badge-success", location: "Tizimín",   online: true,  lastAct: "2h"    },
  { initials: "CR", color: "#4a4a4a", name: "Carlos Ruiz",  email: "carlos.ruiz@sigriego.mx",   role: "Admin",       roleClass: "badge-medium",  location: "Mérida",    online: false, lastAct: "Ayer"  },
];

const GLOBAL_CONFIG = [
  { label: "Modo Mantenimiento", sub: "Desactiva acceso",  checked: false },
  { label: "Registro Abierto",   sub: "Nuevos usuarios",   checked: true  },
  { label: "Notif. Push",        sub: "Alertas globales",  checked: true  },
];

function UserAvatar({ initials, color, size = 30 }) {
  return (
    <div style={{ width: size, height: size, borderRadius: "50%", background: color, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
      <span className="j" style={{ color: "#fff", fontSize: size * 0.33, fontWeight: 800 }}>{initials}</span>
    </div>
  );
}

export function AdminPage() {
  const { mob, tab } = useWindowSize();
  const statCols = mob ? "1fr 1fr" : tab ? "repeat(2,1fr)" : "repeat(4,1fr)";

  return (
    <div className="page-in scroll" style={{ flex: 1, background: T.bg }}>
      <div className="ion-toolbar" style={{ position: "sticky", top: 0, zIndex: 10 }}>
        <span className="ion-title" style={{ display: "flex", alignItems: "center", gap: 7 }}>
          <Shield size={15} color="#5ec8f2"/> Panel de Control
        </span>
        <div style={{ display: "flex", gap: 7 }}>
          <button className="btn-icon" style={{ width: 34, height: 34, position: "relative" }}>
            <Bell size={14}/>
            <div style={{ position: "absolute", top: 5, right: 5, width: 5, height: 5, borderRadius: "50%", background: T.danger }}/>
          </button>
        </div>
      </div>

      <div style={{ padding: mob ? "12px" : "16px 20px" }}>
        {/* Stats grid */}
        <div style={{ display: "grid", gridTemplateColumns: statCols, gap: 10, marginBottom: 16 }}>
          {STATS.map(s => (
            <div key={s.label} style={{ background: T.surf2, border: `1px solid ${T.border}`, borderRadius: 12, padding: "16px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 12 }}>
                <div style={{ width: 34, height: 34, borderRadius: 9, background: s.bg, display: "flex", alignItems: "center", justifyContent: "center" }}>{s.icon}</div>
                <span className={`ion-badge ${s.up ? "badge-success" : "badge-danger"}`} style={{ display: "flex", alignItems: "center", gap: 2 }}>
                  {s.up ? <TrendingUp size={9}/> : <TrendingDown size={9}/>}{s.trend}
                </span>
              </div>
              <div className="ant-statistic">
                <div className="ant-stat-value">{s.value}</div>
                <div className="ant-stat-label">{s.label}</div>
              </div>
            </div>
          ))}
        </div>

        {/* Chart + Config */}
        <div style={{ display: "grid", gridTemplateColumns: mob ? "1fr" : "5fr 3fr", gap: 14, marginBottom: 16 }}>
          <div className="ion-card">
            <div className="ion-card-header" style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span className="j" style={{ color: T.text, fontSize: 13, fontWeight: 700 }}>Actividad de Usuarios</span>
              <div className="ion-segment">
                <button className="ion-seg-btn on">Semana</button>
                <button className="ion-seg-btn">Mes</button>
              </div>
            </div>
            <div className="ion-card-content">
              <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", height: 88, gap: 4 }}>
                {BAR_DATA.map((h, i) => (
                  <div key={i} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 4 }}>
                    <div style={{ width: "100%", height: `${h}%`, background: i >= 5 ? "rgba(93,99,24,.5)" : "rgba(0,77,110,.45)", borderRadius: "3px 3px 0 0", cursor: "pointer", transition: "background .15s" }}/>
                    <span className="j" style={{ fontSize: 9, color: T.muted }}>{DAY_LABELS[i]}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="ion-card">
            <div className="ion-card-header">
              <span className="j" style={{ color: T.text, fontSize: 13, fontWeight: 700, display: "flex", alignItems: "center", gap: 6 }}>
                <Settings size={13} color="#b8c240"/> Config. Global
              </span>
            </div>
            <div className="ion-card-content">
              <div className="ion-list" style={{ border: "none", borderRadius: 0, background: "transparent" }}>
                {GLOBAL_CONFIG.map(o => (
                  <div key={o.label} className="ion-item" style={{ padding: "10px 0" }}>
                    <div className="ion-item-inner">
                      <div className="ion-label">{o.label}</div>
                      <div className="ion-note">{o.sub}</div>
                    </div>
                    <label className="ion-toggle">
                      <input type="checkbox" defaultChecked={o.checked}/>
                      <span className="ion-toggle-slider"/>
                    </label>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Users management */}
        <div className="ion-card" style={{ overflow: "hidden" }}>
          <div className="ion-card-header" style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span className="j" style={{ color: T.text, fontSize: 13, fontWeight: 700 }}>Gestión de Usuarios</span>
            <div style={{ display: "flex", gap: 7 }}>
              <button className="btn-ghost" style={{ padding: "6px 10px", fontSize: 11 }}><Filter size={11}/></button>
              <button className="btn-primary" style={{ padding: "6px 11px", fontSize: 11 }}><Plus size={11}/> Nuevo</button>
            </div>
          </div>

          {mob ? (
            <div className="ion-list" style={{ border: "none", borderRadius: 0 }}>
              {USERS_DATA.map(u => (
                <div key={u.email} className="ion-item">
                  <UserAvatar initials={u.initials} color={u.color} size={32}/>
                  <div className="ion-item-inner">
                    <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
                      <span className="ion-label">{u.name}</span>
                      <span className={`ion-badge ${u.roleClass}`}>{u.role}</span>
                    </div>
                    <div className="ion-note" style={{ display: "flex", gap: 9 }}>
                      <span>{u.location}</span>
                      <span style={{ color: u.online ? T.success : T.muted }}>● {u.lastAct}</span>
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: 5 }}>
                    <button className="btn-icon" style={{ width: 28, height: 28 }}><Edit2 size={11}/></button>
                    <button className="btn-icon" style={{ width: 28, height: 28 }}><Trash2 size={11} color={T.danger}/></button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div style={{ overflowX: "auto" }}>
              <table className="ant-table">
                <thead>
                  <tr>{["Usuario", "Rol", "Ubicación", "Estado", "Última Act.", "Acciones"].map(h => <th key={h}>{h}</th>)}</tr>
                </thead>
                <tbody>
                  {USERS_DATA.map(u => (
                    <tr key={u.email}>
                      <td>
                        <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
                          <UserAvatar initials={u.initials} color={u.color} size={30}/>
                          <div>
                            <div className="j" style={{ fontWeight: 700, fontSize: 13 }}>{u.name}</div>
                            <div className="j" style={{ color: T.muted, fontSize: 10 }}>{u.email}</div>
                          </div>
                        </div>
                      </td>
                      <td><span className={`ion-badge ${u.roleClass}`}>{u.role}</span></td>
                      <td className="j">{u.location}</td>
                      <td>
                        <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
                          <div style={{ width: 7, height: 7, borderRadius: "50%", background: u.online ? T.success : T.muted }}/>
                          <span className="j">{u.online ? "Activo" : "Offline"}</span>
                        </div>
                      </td>
                      <td className="j" style={{ color: T.muted }}>{u.lastAct}</td>
                      <td style={{ textAlign: "right" }}>
                        <button className="btn-icon" style={{ width: 28, height: 28, display: "inline-flex", marginRight: 4 }}><Edit2 size={11}/></button>
                        <button className="btn-icon" style={{ width: 28, height: 28, display: "inline-flex" }}><Trash2 size={11} color={T.danger}/></button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div style={{ padding: "9px 16px", borderTop: `1px solid ${T.border}`, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span className="j" style={{ color: T.muted, fontSize: 11 }}>3 de 156 usuarios</span>
            <div style={{ display: "flex", gap: 7 }}>
              <button className="btn-ghost" style={{ padding: "6px 12px", fontSize: 11 }}>Anterior</button>
              <button className="btn-primary" style={{ padding: "6px 12px", fontSize: 11 }}>Siguiente</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
