import {
  IonPage, IonHeader, IonToolbar, IonTitle, IonButtons, IonMenuButton,
  IonContent, IonCard, IonCardHeader, IonCardContent,
  IonList, IonItem, IonLabel,
} from '@ionic/react';
import { useHistory } from 'react-router-dom';
import {
  Settings, Edit2, Mail, Phone, MapPin, Grid, CheckCircle,
  Zap, Activity, LogOut, ChevronRight,
} from 'lucide-react';
import { T } from '../tokens/theme';
import { USER } from '../constants/user';
export function ProfilePage() {
  const history = useHistory();

  return (
    <IonPage>
      <IonHeader>
        <IonToolbar>
          <IonButtons slot="start"><IonMenuButton/></IonButtons>
          <IonTitle>Mi Perfil</IonTitle>
          <IonButtons slot="end">
            <button className="btn-icon" style={{ width: 32, height: 32, marginRight: 8 }}><Settings size={14}/></button>
          </IonButtons>
        </IonToolbar>
      </IonHeader>

      <IonContent>
        <div style={{ padding: '16px', display: 'flex', justifyContent: 'center' }}>
          <div style={{ width: '100%', maxWidth: 520 }}>

            {/* Profile hero */}
            <IonCard style={{ marginBottom: 12, overflow: 'hidden' }}>
              <div style={{ height: 76, background: 'linear-gradient(135deg, #004D6E 0%, #5d6318 100%)' }}/>
              <IonCardContent style={{ paddingTop: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', marginTop: -28 }}>
                <div style={{ width: 56, height: 56, borderRadius: '50%', background: T.item, border: `3px solid ${T.surf2}`, display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 8px 24px rgba(0,0,0,.5)', position: 'relative', marginBottom: 10 }}>
                  <span className="j" style={{ color: '#fff', fontSize: 18, fontWeight: 800 }}>{USER.initials}</span>
                  <div style={{ position: 'absolute', bottom: 1, right: 1, width: 12, height: 12, borderRadius: '50%', background: T.success, border: `2px solid ${T.surf2}` }}/>
                </div>
                <h2 className="j" style={{ color: T.text, fontSize: 19, fontWeight: 800, marginBottom: 2 }}>{USER.name}</h2>
                <p className="j" style={{ color: T.muted, fontSize: 13, marginBottom: 12 }}>{USER.role}</p>
                <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 6, marginBottom: 16 }}>
                  <span className="ion-badge badge-primary"><MapPin size={9}/> Valladolid, Yuc.</span>
                  <span className="ion-badge badge-secondary"><Grid size={9}/> 3 Parcelas</span>
                  <span className="ion-badge badge-success"><CheckCircle size={9}/> Verificado</span>
                </div>
                <button className="btn-primary" style={{ minWidth: 180 }} onClick={() => history.push('/tabs/parcelas')}>
                  <Grid size={13}/> Ver mis Parcelas
                </button>
              </IonCardContent>
            </IonCard>

            {/* Stats */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 10, marginBottom: 12 }}>
              {[
                ['856', 'kWh gen.',  <Zap size={13} color="#ffc409"/>],
                ['3',   'Parcelas',  <MapPin size={13} color="#5ec8f2"/>],
                ['98%', 'Uptime',    <Activity size={13} color={T.success}/>],
              ].map(([v, l, ic]) => (
                <IonCard key={l}>
                  <IonCardContent style={{ textAlign: 'center', padding: '12px' }}>
                    <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 5 }}>{ic}</div>
                    <div className="ant-stat-value" style={{ fontSize: 18, textAlign: 'center' }}>{v}</div>
                    <div className="ant-stat-label" style={{ textAlign: 'center', marginTop: 2 }}>{l}</div>
                  </IonCardContent>
                </IonCard>
              ))}
            </div>

            {/* Contact info */}
            <IonCard style={{ marginBottom: 12 }}>
              <IonCardHeader>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span className="j" style={{ color: T.text, fontSize: 13, fontWeight: 700 }}>Información de Contacto</span>
                  <button className="btn-icon" style={{ width: 28, height: 28 }}><Edit2 size={12}/></button>
                </div>
              </IonCardHeader>
              <IonCardContent style={{ padding: 0 }}>
                <IonList lines="inset" style={{ background: 'transparent', margin: 0 }}>
                  {[
                    [<Mail size={14} color="#5ec8f2"/>,  'Correo',    USER.email],
                    [<Phone size={14} color="#5ec8f2"/>, 'Teléfono',  '+52 999 123 4567'],
                    [<MapPin size={14} color="#5ec8f2"/>,'Ubicación', 'Valladolid, Yucatán'],
                  ].map(([ic, label, value]) => (
                    <IonItem key={label} button detail={false} onClick={() => {}}>
                      <div slot="start" style={{ width: 34, height: 34, borderRadius: '50%', background: 'rgba(0,77,110,.15)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{ic}</div>
                      <IonLabel>
                        <p style={{ color: T.muted, fontSize: 11, marginBottom: 2 }}>{label}</p>
                        <h3 className="j" style={{ fontSize: 13, fontWeight: 600 }}>{value}</h3>
                      </IonLabel>
                      <ChevronRight size={14} color={T.muted} slot="end"/>
                    </IonItem>
                  ))}
                </IonList>
              </IonCardContent>
            </IonCard>

            <button className="btn-danger-ghost" style={{ width: '100%' }}>
              <LogOut size={13}/> Cerrar Sesión
            </button>
            <div style={{ height: 20 }}/>

          </div>
        </div>
      </IonContent>
    </IonPage>
  );
}
