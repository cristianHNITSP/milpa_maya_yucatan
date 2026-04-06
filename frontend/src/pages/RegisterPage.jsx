import { IonPage, IonContent } from '@ionic/react';
import { useHistory } from 'react-router-dom';
import { Mail, Phone, User, ArrowRight, Leaf, ChevronLeft } from 'lucide-react';
import { T } from '../tokens/theme';

const FIELDS = [
  { label: 'Nombre Completo',    icon: <User size={14}/>,  type: 'text',  placeholder: 'Juan Pérez'         },
  { label: 'Correo Electrónico', icon: <Mail size={14}/>,  type: 'email', placeholder: 'juan@sigriego.mx'   },
  { label: 'Teléfono',           icon: <Phone size={14}/>, type: 'tel',   placeholder: '999 123 4567'        },
];

export function RegisterPage() {
  const history = useHistory();

  return (
    <IonPage>
      <IonContent>
        <div className="page-in" style={{ width: '100%', height: '100%', background: T.bg, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, overflow: 'auto' }}>
          <div style={{ width: '100%', maxWidth: 780, borderRadius: 16, overflow: 'hidden', boxShadow: '0 24px 64px rgba(0,0,0,.6)', display: 'flex' }}>

            {/* Left hero */}
            <div style={{ flex: 1, background: 'linear-gradient(160deg,#142008,#002d40)', padding: '40px 32px', display: 'flex', flexDirection: 'column', justifyContent: 'center', position: 'relative', overflow: 'hidden' }}>
              <div style={{ position: 'absolute', inset: 0, opacity: .04, backgroundImage: `radial-gradient(circle,#b8c240 1px,transparent 1px)`, backgroundSize: '24px 24px' }}/>
              <div style={{ position: 'relative' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 9, marginBottom: 28 }}>
                  <div style={{ width: 36, height: 36, borderRadius: 10, background: `linear-gradient(145deg,${T.primary},${T.primaryLight})`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <Leaf size={17} color="#fff"/>
                  </div>
                  <span className="j" style={{ color: '#fff', fontWeight: 800, fontSize: 16 }}>MILPA MAYA</span>
                </div>
                <h2 className="j" style={{ color: '#fff', fontSize: 26, fontWeight: 800, marginBottom: 10, lineHeight: 1.25 }}>Únete al sistema de gestión agrícola</h2>
                <p className="j" style={{ color: 'rgba(255,255,255,.5)', fontSize: 13, lineHeight: 1.75, marginBottom: 28 }}>Tecnología solar al servicio del campo yucateco.</p>
                <div style={{ background: 'rgba(0,0,0,.3)', borderRadius: 12, padding: 16, border: `1px solid ${T.border2}`, display: 'flex' }}>
                  {[['856', 'Sistemas'], ['12.4k', 'Ha.'], ['98%', 'Uptime']].map(([v, l]) => (
                    <div key={l} style={{ flex: 1, textAlign: 'center' }}>
                      <div className="j mono" style={{ color: '#fff', fontSize: 22, fontWeight: 700 }}>{v}</div>
                      <div className="j" style={{ color: T.muted, fontSize: 10, marginTop: 2, textTransform: 'uppercase', letterSpacing: .5 }}>{l}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Right form */}
            <div style={{ width: 370, background: T.surf2, padding: '36px 32px', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
              <button onClick={() => history.goBack()} className="ion-back-btn" style={{ marginBottom: 18, display: 'flex', alignItems: 'center', gap: 4, background: 'none', border: 'none', color: T.primary, cursor: 'pointer', fontSize: 14, fontWeight: 600, fontFamily: "'Plus Jakarta Sans',sans-serif" }}>
                <ChevronLeft size={14}/> Volver
              </button>
              <h2 className="j" style={{ color: T.text, fontSize: 21, fontWeight: 800, marginBottom: 3 }}>Crear Cuenta</h2>
              <p className="j" style={{ color: T.muted, fontSize: 13, marginBottom: 20 }}>Ingresa tus datos para comenzar</p>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 13 }}>
                {FIELDS.map(f => (
                  <div key={f.label}>
                    <label className="ant-label">{f.label}</label>
                    <div className="ant-input-wrap">
                      <span className="ant-input-prefix">{f.icon}</span>
                      <input className="ant-input" type={f.type} placeholder={f.placeholder}/>
                    </div>
                  </div>
                ))}
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: 9 }}>
                  <input type="checkbox" style={{ marginTop: 2 }}/>
                  <span className="j" style={{ fontSize: 12, color: T.muted, lineHeight: 1.65 }}>
                    Acepto los <span style={{ color: '#5ec8f2', cursor: 'pointer' }}>Términos</span> y la <span style={{ color: '#5ec8f2', cursor: 'pointer' }}>Política de Privacidad</span>.
                  </span>
                </div>
                <button className="btn-primary" style={{ width: '100%', marginTop: 2 }} onClick={() => history.push('/tabs/map')}>
                  Registrarse <ArrowRight size={15}/>
                </button>
              </div>

              <p className="j" style={{ textAlign: 'center', color: T.muted, fontSize: 12, marginTop: 18 }}>
                ¿Ya tienes cuenta?{' '}
                <span style={{ color: '#b8c240', fontWeight: 700, cursor: 'pointer' }} onClick={() => history.push('/login')}>Iniciar Sesión</span>
              </p>
            </div>
          </div>
        </div>
      </IonContent>
    </IonPage>
  );
}
