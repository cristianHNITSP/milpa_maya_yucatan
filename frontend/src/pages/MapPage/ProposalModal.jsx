import {
  IonHeader, IonToolbar, IonTitle, IonButtons, IonButton,
  IonContent, IonFooter,
} from '@ionic/react';
import {
  Sun, Droplets, Cable, Hammer, Zap, Cpu, Wheat, Leaf,
  Layers, ChevronRight, DollarSign, Download, Save, X, Check, ClipboardList,
} from 'lucide-react';
import { T } from '../../tokens/theme';

const LINE_ITEMS = [
  { icon: <Sun size={28} color="#ffc409"/>,      iconBg: 'rgba(255,196,9,.15)',   color: '#ffc409', bg: 'rgba(255,196,9,.07)',   name: 'Sistema Fotovoltaico 5kW',   desc: '4 paneles monocristalinos 450W, inversor híbrido 5kW, estructura de aluminio galvanizado.',              price: 65200 },
  { icon: <Droplets size={28} color="#5ec8f2"/>, iconBg: 'rgba(94,200,242,.15)',  color: '#5ec8f2', bg: 'rgba(94,200,242,.07)',  name: 'Bomba Sumergible 1HP',       desc: 'Bomba solar de alta eficiencia, 120 litros/min, altura máx. 45m. Controlador MPPT 60A incluido.',    price: 18450 },
  { icon: <Cable size={28} color="#c084fc"/>,    iconBg: 'rgba(192,132,252,.15)', color: '#c084fc', bg: 'rgba(192,132,252,.07)', name: 'Cableado y Tuberías',        desc: 'Cable 10 AWG, tubería PVC Sch 40, conectores y accesorios de instalación.',                          price: 4900  },
  { icon: <Hammer size={28} color="#4cda7e"/>,   iconBg: 'rgba(45,211,111,.15)',  color: '#4cda7e', bg: 'rgba(45,211,111,.06)',  name: 'Instalación y Capacitación', desc: 'Mano de obra especializada, viáticos a Valladolid, pruebas finales y capacitación básica al usuario.', price: 12000 },
];

const FLOW_NODES = [
  { icon: <Sun size={20} color="#ffc409"/>,      bg: 'rgba(255,196,9,.15)',  border: 'rgba(255,196,9,.4)',  label: '4 Paneles\n450W c/u' },
  { icon: <Zap size={20} color="#b8c240"/>,      bg: 'rgba(184,194,64,.15)', border: 'rgba(184,194,64,.4)', label: '1,800W\nPotencia'    },
  { icon: <Cpu size={20} color="#5ec8f2"/>,      bg: 'rgba(94,200,242,.15)', border: 'rgba(94,200,242,.4)', label: 'Bomba\n1 HP'         },
  { icon: <Droplets size={20} color="#4cda7e"/>, bg: 'rgba(45,211,111,.15)', border: 'rgba(45,211,111,.4)', label: 'Tanque\n~5,000L'     },
  { icon: <Wheat size={20} color="#b8c240"/>,    bg: 'rgba(184,194,64,.15)', border: 'rgba(184,194,64,.4)', label: 'Tu\nParcela'         },
];

export function ProposalModal({ parcel, onClose, onSave }) {
  const subtotal = LINE_ITEMS.reduce((acc, x) => acc + x.price, 0);
  const iva      = Math.round(subtotal * 0.16);

  return (
    <>
      <IonHeader>
        <IonToolbar>
          <div slot="start" style={{ display: 'flex', alignItems: 'center', gap: 11, paddingLeft: 16 }}>
            <div style={{ width: 44, height: 44, borderRadius: 12, background: 'rgba(184,194,64,.15)', border: '1px solid rgba(184,194,64,.3)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <ClipboardList size={22} color="#b8c240"/>
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 3 }}>
                <span className="ion-badge badge-warning"><Check size={9}/> Propuesta Lista</span>
                <span className="j" style={{ fontSize: 11, color: T.muted }}>· {parcel?.name}</span>
              </div>
              <IonTitle style={{ padding: 0, fontSize: 15, fontWeight: 800 }}>Tu Sistema de Riego Solar</IonTitle>
            </div>
          </div>
          <IonButtons slot="end">
            <IonButton onClick={onClose} fill="clear"><X size={15}/></IonButton>
          </IonButtons>
        </IonToolbar>
      </IonHeader>

      <IonContent style={{ '--background': T.surf }}>
        <div style={{ padding: 20 }}>
          {/* Flow diagram */}
          <div style={{ background: 'rgba(0,0,0,.2)', borderRadius: 12, padding: '14px 16px', border: `1px solid ${T.border}`, marginBottom: 16 }}>
            <div className="j" style={{ fontSize: 11, color: T.muted, textTransform: 'uppercase', letterSpacing: .5, marginBottom: 12, display: 'flex', alignItems: 'center', gap: 6 }}>
              <Layers size={11}/> Tu sistema completo
            </div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-around', flexWrap: 'wrap', gap: 6 }}>
              {FLOW_NODES.map((n, i, arr) => (
                <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 5 }}>
                    <div style={{ width: 44, height: 44, borderRadius: 12, background: n.bg, border: `1px solid ${n.border}`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{n.icon}</div>
                    <div className="j" style={{ fontSize: 9, color: T.muted, textAlign: 'center', whiteSpace: 'pre-line', lineHeight: 1.2 }}>{n.label}</div>
                  </div>
                  {i < arr.length - 1 && <ChevronRight size={14} color={T.border2} style={{ marginBottom: 14, flexShrink: 0 }}/>}
                </div>
              ))}
            </div>
          </div>

          {/* Line items */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 16 }}>
            {LINE_ITEMS.map((item, i) => (
              <div key={i} style={{ background: item.bg, border: `1px solid ${item.color}25`, borderRadius: 12, padding: '14px 16px', display: 'flex', gap: 13, alignItems: 'flex-start' }}>
                <div style={{ width: 52, height: 52, borderRadius: 12, background: item.iconBg, border: `1px solid ${item.color}30`, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>{item.icon}</div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8, marginBottom: 4 }}>
                    <h4 className="j" style={{ color: T.text, fontSize: 13, fontWeight: 800, lineHeight: 1.25 }}>{item.name}</h4>
                    <span className="j mono" style={{ color: item.color, fontSize: 13, fontWeight: 800, whiteSpace: 'nowrap', flexShrink: 0 }}>${item.price.toLocaleString()}</span>
                  </div>
                  <p className="j" style={{ color: T.muted, fontSize: 11, lineHeight: 1.6 }}>{item.desc}</p>
                </div>
              </div>
            ))}
          </div>

          {/* Cost summary */}
          <div style={{ background: 'rgba(0,0,0,.25)', borderRadius: 12, border: `1px solid ${T.border}`, overflow: 'hidden', marginBottom: 14 }}>
            <div style={{ padding: '12px 16px', borderBottom: `1px solid ${T.border}`, display: 'flex', alignItems: 'center', gap: 8 }}>
              <div style={{ width: 30, height: 30, borderRadius: 8, background: 'rgba(0,77,110,.25)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <DollarSign size={15} color="#5ec8f2"/>
              </div>
              <span className="j" style={{ color: T.text, fontSize: 13, fontWeight: 800 }}>Resumen de Costos</span>
            </div>
            <div style={{ padding: '12px 16px' }}>
              {[['Materiales y equipo', `$${subtotal.toLocaleString()}`], ['IVA (16%)', `$${iva.toLocaleString()}`]].map(([l, v]) => (
                <div key={l} style={{ display: 'flex', justifyContent: 'space-between', padding: '7px 0', borderBottom: `1px solid ${T.border}` }}>
                  <span className="j" style={{ color: T.muted, fontSize: 13 }}>{l}</span>
                  <span className="j mono" style={{ color: T.text, fontSize: 13, fontWeight: 700 }}>{v}</span>
                </div>
              ))}
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '14px 0 6px', alignItems: 'center' }}>
                <div>
                  <div className="j" style={{ color: T.muted, fontSize: 12 }}>Total a pagar</div>
                  <div className="j" style={{ fontSize: 10, color: T.muted }}>Válido por 15 días</div>
                </div>
                <div>
                  <span className="j mono" style={{ color: T.text, fontSize: 28, fontWeight: 800 }}>${(subtotal + iva).toLocaleString()}</span>
                  <span className="j" style={{ color: T.muted, fontSize: 12, marginLeft: 5 }}>MXN</span>
                </div>
              </div>
            </div>
          </div>

          {/* Savings callout */}
          <div style={{ background: 'rgba(45,211,111,.07)', borderRadius: 10, padding: '13px 16px', border: '1px solid rgba(45,211,111,.2)', display: 'flex', gap: 12, alignItems: 'center' }}>
            <div style={{ width: 48, height: 48, borderRadius: 12, background: 'rgba(45,211,111,.15)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <Leaf size={24} color={T.success}/>
            </div>
            <div>
              <div className="j" style={{ color: T.text, fontSize: 13, fontWeight: 800, marginBottom: 3 }}>Sin diesel, sin electricidad</div>
              <div className="j" style={{ color: T.muted, fontSize: 11, lineHeight: 1.6 }}>
                Este sistema se paga solo en aproximadamente <strong style={{ color: T.text }}>2-3 temporadas</strong>. Después, el riego es <strong style={{ color: T.text }}>gratis para siempre</strong>.
              </div>
            </div>
          </div>
        </div>
      </IonContent>

      <IonFooter>
        <IonToolbar style={{ '--background': T.surf, padding: '4px 16px' }}>
          <IonButtons slot="start">
            <button className="btn-ghost" style={{ gap: 6 }}><Download size={13}/> Descargar PDF</button>
          </IonButtons>
          <IonButtons slot="end" style={{ gap: 8 }}>
            <button className="btn-ghost" onClick={onClose}>Cerrar</button>
            <button className="btn-secondary" onClick={onSave}><Save size={13}/> Guardar Propuesta</button>
          </IonButtons>
        </IonToolbar>
      </IonFooter>
    </>
  );
}
