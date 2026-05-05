import { useState } from 'react';
import { IonPage, IonContent } from '@ionic/react';
import { useHistory } from 'react-router-dom';
import { Mail, Lock, Eye, EyeOff, ArrowRight, Leaf, Check } from 'lucide-react';
import { T } from '../tokens/theme';
import { USER } from '../constants/user';

export function LoginPage() {
  const [showPass, setShowPass] = useState(false);
  const history = useHistory();

  return (
    <IonPage>
      <IonContent>
        <div className="page-in" style={{ width: '100%', height: '100%', background: T.bg, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, overflow: 'auto' }}>
          <div style={{ width: '100%', maxWidth: 820, borderRadius: 16, overflow: 'hidden', boxShadow: '0 24px 64px rgba(0,0,0,.6)', display: 'flex' }}>

            {/* Left hero */}
            <div style={{ flex: 1, background: 'linear-gradient(160deg,#002d40 0%,#081a0d 55%,#162210 100%)', padding: '44px 36px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', position: 'relative', overflow: 'hidden' }}>
              <div style={{ position: 'absolute', inset: 0, opacity: .04, backgroundImage: `repeating-linear-gradient(0deg,#5ec8f2 0,#5ec8f2 1px,transparent 1px,transparent 40px),repeating-linear-gradient(90deg,#5ec8f2 0,#5ec8f2 1px,transparent 1px,transparent 40px)` }} />
              <div style={{ position: 'relative' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 36 }}>
                  <div style={{ width: 40, height: 40, borderRadius: 12, background: `linear-gradient(145deg,${T.primary},${T.primaryLight})`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <Leaf size={20} color="#fff" />
                  </div>
                  <span className="j" style={{ color: '#fff', fontWeight: 800, fontSize: 18 }}>MILPA MAYA</span>
                </div>
                <h2 className="j" style={{ color: '#fff', fontSize: 28, fontWeight: 800, lineHeight: 1.25, marginBottom: 12 }}>Infraestructura Solar para el Campo Yucateco</h2>
                <p className="j" style={{ color: 'rgba(255,255,255,.5)', fontSize: 14, lineHeight: 1.75 }}>Dimensiona, gestiona y monitorea sistemas de riego solar en parcelas agrícolas.</p>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
                {['Monitoreo en tiempo real', 'Optimización de recursos hídricos', 'Reportes automatizados y propuestas'].map(l => (
                  <div key={l} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <div style={{ width: 20, height: 20, borderRadius: '50%', background: 'rgba(45,211,111,.15)', border: '1px solid rgba(45,211,111,.3)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      <Check size={11} color={T.success} />
                    </div>
                    <span className="j" style={{ color: 'rgba(255,255,255,.65)', fontSize: 13 }}>{l}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Right form */}
            <div style={{ width: 330, background: T.surf2, padding: '40px 34px', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
              <h1 className="j" style={{ color: T.text, fontSize: 22, fontWeight: 800, marginBottom: 3 }}>Iniciar Sesión</h1>
              <p className="j" style={{ color: T.muted, fontSize: 13, marginBottom: 26 }}>Accede a tu panel de control</p>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div>
                  <label className="ant-label">Correo Electrónico</label>
                  <div className="ant-input-wrap">
                    <span className="ant-input-prefix"><Mail size={14} /></span>
                    <input className="ant-input" type="email" placeholder="usuario@SIMDES.mx" defaultValue={USER.email} />
                  </div>
                </div>
                <div>
                  <label className="ant-label">Contraseña</label>
                  <div className="ant-input-wrap">
                    <span className="ant-input-prefix"><Lock size={14} /></span>
                    <input className="ant-input" type={showPass ? 'text' : 'password'} placeholder="••••••••" style={{ paddingRight: 38 }} />
                    <button className="ant-input-suffix" onClick={() => setShowPass(v => !v)}>
                      {showPass ? <EyeOff size={14} /> : <Eye size={14} />}
                    </button>
                  </div>
                </div>
                <div style={{ textAlign: 'right', marginTop: -6 }}>
                  <span className="j" style={{ fontSize: 12, color: '#5ec8f2', cursor: 'pointer', fontWeight: 600 }}>¿Olvidaste tu contraseña?</span>
                </div>
                <button className="btn-primary" style={{ width: '100%' }} onClick={() => history.push('/tabs/map')}>
                  Iniciar Sesión <ArrowRight size={15} />
                </button>
              </div>

              <div className="ant-divider" style={{ margin: '22px 0' }} />
              <p className="j" style={{ textAlign: 'center', color: T.muted, fontSize: 13 }}>
                ¿No tienes cuenta?{' '}
                <span style={{ color: '#b8c240', fontWeight: 700, cursor: 'pointer' }} onClick={() => history.push('/register')}>Registrarse</span>
              </p>
            </div>
          </div>
        </div>
      </IonContent>
    </IonPage>
  );
}
