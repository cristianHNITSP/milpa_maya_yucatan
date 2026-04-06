import { IonMenuToggle } from '@ionic/react';
import { useLocation, useHistory } from 'react-router-dom';
import { MapPin, Grid, Shield, User, ChevronRight, Leaf, LogOut } from 'lucide-react';
import { T } from '../../tokens/theme';
import { USER } from '../../constants/user';
import { NavIco } from './NavIco';

const NAV_ITEMS = [
  { path: '/tabs/map',      icon: <MapPin size={18} color="#5ec8f2"/>,  bg: 'rgba(0,77,110,.3)',     label: 'Mapa General',   sub: 'Ver y marcar parcelas' },
  { path: '/tabs/parcelas', icon: <Grid size={18} color="#b8c240"/>,    bg: 'rgba(93,99,24,.3)',     label: 'Mis Parcelas',   sub: 'Lista de proyectos'   },
  { path: '/tabs/admin',    icon: <Shield size={18} color="#c084fc"/>,  bg: 'rgba(192,132,252,.15)', label: 'Administración', sub: 'Usuarios y config.'  },
  { path: '/tabs/profile',  icon: <User size={18} color="#ffc409"/>,    bg: 'rgba(255,196,9,.15)',   label: 'Mi Perfil',      sub: 'Cuenta y datos'       },
];

export function SideContent() {
  const location = useLocation();
  const history  = useHistory();

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      {/* Brand */}
      <div style={{ padding: '18px 14px 16px', borderBottom: `1px solid ${T.border}` }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{ width: 38, height: 38, borderRadius: 12, background: `linear-gradient(145deg,${T.primary},${T.primaryLight})`, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <Leaf size={20} color="#fff"/>
          </div>
          <div>
            <div className="j" style={{ color: T.text, fontWeight: 800, fontSize: 15, lineHeight: 1.1 }}>MILPA MAYA</div>
            <div className="j" style={{ color: T.muted, fontSize: 10, marginTop: 1 }}>Riego Solar para el Campo</div>
          </div>
        </div>
      </div>

      {/* Nav */}
      <nav style={{ flex: 1, padding: '12px 10px', display: 'flex', flexDirection: 'column', gap: 4, overflowY: 'auto' }}>
        {NAV_ITEMS.map(x => {
          const active = location.pathname === x.path;
          return (
            <IonMenuToggle key={x.path} autoHide={false}>
              <button
                onClick={() => history.push(x.path)}
                style={{
                  display: 'flex', alignItems: 'center', gap: 11, padding: '10px',
                  borderRadius: 12, cursor: 'pointer', transition: 'all .15s',
                  border: `1px solid ${active ? 'rgba(0,77,110,.4)' : 'transparent'}`,
                  background: active ? 'rgba(0,77,110,.18)' : 'transparent',
                  width: '100%', textAlign: 'left',
                }}
              >
                <NavIco bg={x.bg}>{x.icon}</NavIco>
                <div style={{ minWidth: 0 }}>
                  <div className="j" style={{ color: active ? '#5ec8f2' : T.text, fontSize: 13, fontWeight: 700, lineHeight: 1.2 }}>{x.label}</div>
                  <div className="j" style={{ color: T.muted, fontSize: 10, marginTop: 1 }}>{x.sub}</div>
                </div>
                {active && <ChevronRight size={13} color="#5ec8f2" style={{ marginLeft: 'auto', flexShrink: 0 }}/>}
              </button>
            </IonMenuToggle>
          );
        })}
      </nav>

      {/* User footer */}
      <div style={{ padding: '10px', borderTop: `1px solid ${T.border}` }}>
        <IonMenuToggle autoHide={false}>
          <button
            onClick={() => history.push('/tabs/profile')}
            style={{ display: 'flex', alignItems: 'center', gap: 9, padding: '10px', borderRadius: 12, background: 'rgba(0,0,0,.25)', cursor: 'pointer', width: '100%', border: `1px solid ${T.border}` }}
          >
            <div style={{ width: 34, height: 34, borderRadius: '50%', background: `linear-gradient(145deg,${T.primary},${T.secondary})`, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <span className="j" style={{ color: '#fff', fontSize: 11, fontWeight: 800 }}>{USER.initials}</span>
            </div>
            <div style={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
              <div className="j" style={{ color: T.text, fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{USER.name}</div>
              <div className="j" style={{ color: T.muted, fontSize: 10 }}>{USER.role}</div>
            </div>
            <LogOut size={14} color={T.muted}/>
          </button>
        </IonMenuToggle>
      </div>
    </div>
  );
}
