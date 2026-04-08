import {
  IonList, IonItem, IonLabel, IonMenuToggle,
} from '@ionic/react';
import { useLocation } from 'react-router-dom';
import { MapPin, Grid, Shield, User, Leaf, LogOut, ChevronRight } from 'lucide-react';
import { T } from '../../tokens/theme';
import { USER } from '../../constants/user';

const NAV_ITEMS = [
  { path: '/tabs/map',      icon: <MapPin  size={18} color="#5ec8f2"/>, bg: 'rgba(0,77,110,.3)',     label: 'Mapa General',   sub: 'Ver y marcar parcelas' },
  { path: '/tabs/parcelas', icon: <Grid    size={18} color="#b8c240"/>, bg: 'rgba(93,99,24,.3)',     label: 'Mis Parcelas',   sub: 'Lista de proyectos'   },
  { path: '/tabs/admin',    icon: <Shield  size={18} color="#c084fc"/>, bg: 'rgba(192,132,252,.15)', label: 'Administración', sub: 'Usuarios y config.'  },
  { path: '/tabs/profile',  icon: <User    size={18} color="#ffc409"/>, bg: 'rgba(255,196,9,.15)',   label: 'Mi Perfil',      sub: 'Cuenta y datos'       },
];

export function SideContent() {
  const location = useLocation();

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>

      {/* Brand */}
      <div style={{ padding: '18px 14px 16px', borderBottom: `1px solid ${T.border}`, flexShrink: 0 }}>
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

      {/* Navegación */}
      <IonList lines="none" style={{ flex: 1, background: 'transparent', padding: '8px', overflowY: 'auto' }}>
        {NAV_ITEMS.map(x => {
          const active = location.pathname === x.path;
          return (
            <IonMenuToggle key={x.path} autoHide={false}>
              <IonItem
                routerLink={x.path}
                routerDirection="none"
                detail={false}
                lines="none"
                style={{
                  '--background':       active ? 'rgba(0,77,110,.18)' : 'transparent',
                  '--background-hover': 'rgba(255,255,255,.05)',
                  '--border-radius':    '12px',
                  '--border-color':     active ? 'rgba(0,77,110,.4)' : 'transparent',
                  '--border-width':     '1px',
                  '--border-style':     'solid',
                  '--min-height':       '52px',
                  '--padding-start':    '10px',
                  '--padding-end':      '10px',
                  '--inner-padding-end':'0',
                  marginBottom: '4px',
                }}
              >
                <div slot="start" style={{ width: 36, height: 36, borderRadius: 10, background: x.bg, display: 'flex', alignItems: 'center', justifyContent: 'center', marginRight: 11, flexShrink: 0 }}>
                  {x.icon}
                </div>
                <IonLabel>
                  <h3 className="j" style={{ fontSize: 13, fontWeight: 700, color: active ? '#5ec8f2' : T.text }}>{x.label}</h3>
                  <p>{x.sub}</p>
                </IonLabel>
                {active && <ChevronRight size={13} color="#5ec8f2" slot="end"/>}
              </IonItem>
            </IonMenuToggle>
          );
        })}
      </IonList>

      {/* Usuario */}
      <div style={{ padding: '10px', borderTop: `1px solid ${T.border}`, flexShrink: 0 }}>
        <IonMenuToggle autoHide={false}>
          <IonItem
            routerLink="/tabs/profile"
            routerDirection="none"
            detail={false}
            lines="none"
            style={{
              '--background':       'rgba(0,0,0,.25)',
              '--background-hover': 'rgba(255,255,255,.04)',
              '--border-radius':    '12px',
              '--border-color':     T.border,
              '--border-width':     '1px',
              '--border-style':     'solid',
              '--min-height':       '52px',
              '--padding-start':    '10px',
              '--padding-end':      '10px',
              '--inner-padding-end':'0',
            }}
          >
            <div slot="start" style={{ width: 34, height: 34, borderRadius: '50%', background: `linear-gradient(145deg,${T.primary},${T.secondary})`, display: 'flex', alignItems: 'center', justifyContent: 'center', marginRight: 9, flexShrink: 0 }}>
              <span className="j" style={{ color: '#fff', fontSize: 11, fontWeight: 800 }}>{USER.initials}</span>
            </div>
            <IonLabel>
              <h3 className="j" style={{ fontSize: 12, fontWeight: 700 }}>{USER.name}</h3>
              <p>{USER.role}</p>
            </IonLabel>
            <LogOut size={14} color={T.muted} slot="end"/>
          </IonItem>
        </IonMenuToggle>
      </div>

    </div>
  );
}
