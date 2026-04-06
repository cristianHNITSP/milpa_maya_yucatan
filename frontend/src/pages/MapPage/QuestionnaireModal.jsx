import { useState } from 'react';
import {
  IonHeader, IonToolbar, IonTitle, IonButtons, IonButton,
  IonContent, IonFooter,
} from '@ionic/react';
import {
  MapPin, Ruler, Layers, Sprout, Leaf, Wheat, CloudRain, Droplets,
  Zap, Cpu, Wrench, Building2, Sun, Cable, Mountain, Check, AlertCircle,
  X, ChevronLeft, ChevronRight, Calculator, Pencil, Settings, Monitor,
  DollarSign, CheckCircle, MoveVertical, Waves,
} from 'lucide-react';
import { T } from '../../tokens/theme';
import { FieldLabel } from '../../components/ui/FieldLabel';
import { VisualSelect } from '../../components/ui/VisualSelect';

const STEP_META = [
  { label: '¿Qué siembras?',   sub: 'Tipo de cultivo',    icon: <Sprout size={22} color="#4cda7e"/>, color: '#4cda7e' },
  { label: '¿Qué distancias?', sub: 'Medidas del terreno', icon: <Ruler size={22} color="#5ec8f2"/>, color: '#5ec8f2' },
  { label: '¿Qué equipo?',     sub: 'Bomba y paneles',     icon: <Zap size={22} color="#ffc409"/>,   color: '#ffc409' },
];

const CULTIVO_OPTS = [
  { k: 'maiz',     icon: <Wheat size={28} color="#b8c240"/>,   label: 'Maíz / Milpa',  sub: 'Tradicional',     color: '#b8c240' },
  { k: 'horta',    icon: <Sprout size={28} color="#4cda7e"/>,  label: 'Hortalizas',    sub: 'Verduras',         color: '#4cda7e' },
  { k: 'frutal',   icon: <Leaf size={28} color="#f59e0b"/>,    label: 'Frutales',      sub: 'Árboles frutales', color: '#f59e0b' },
  { k: 'pastizal', icon: <Layers size={28} color="#a3e635"/>,  label: 'Pastizal',      sub: 'Ganadería',        color: '#a3e635' },
];

const CICLO_OPTS = [
  { k: 'temporal', icon: <CloudRain size={28} color="#5ec8f2"/>, label: 'Temporal',       sub: 'Solo en lluvia', color: '#5ec8f2' },
  { k: 'continuo', icon: <Droplets size={28} color="#004D6E"/>,  label: 'Riego continuo', sub: 'Todo el año',    color: '#004D6E' },
];

const BOMBA_OPTS = [
  { k: '0.5hp', icon: <Settings size={26} color="#4cda7e"/>,  label: '0.5 HP', sub: 'Pequeña\n< 500 m²',      color: '#4cda7e' },
  { k: '1hp',   icon: <Cpu size={26} color="#5ec8f2"/>,       label: '1 HP',   sub: 'Mediana\n500–1,200 m²',  color: '#5ec8f2' },
  { k: '1.5hp', icon: <Wrench size={26} color="#ffc409"/>,    label: '1.5 HP', sub: 'Grande\n1,200–2,000 m²', color: '#ffc409' },
  { k: '2hp',   icon: <Building2 size={26} color="#c084fc"/>, label: '2 HP',   sub: 'Muy grande\n> 2,000 m²', color: '#c084fc' },
];

function StepCultivo({ parcel, cultivo, setCultivo, ciclo, setCiclo }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }} className="page-in">
      <div style={{ background: 'rgba(0,0,0,.2)', borderRadius: 10, padding: '11px 14px', border: `1px solid ${T.border}`, display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'center' }}>
        {[
          [<Ruler size={14} color={T.muted}/>, parcel?.area || '1,024 m²', 'Área'],
          [<MapPin size={14} color={T.muted}/>, "K'ankab", 'Tipo de suelo'],
          [<Layers size={14} color={T.muted}/>, 'Plana', 'Topografía'],
        ].map(([ic, v, l]) => (
          <div key={l} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {ic}
            <div>
              <div className="j" style={{ fontSize: 9, color: T.muted, textTransform: 'uppercase', letterSpacing: .4 }}>{l}</div>
              <div className="j" style={{ fontSize: 12, fontWeight: 700, color: T.text }}>{v}</div>
            </div>
          </div>
        ))}
      </div>
      <div>
        <FieldLabel icon={<Sprout size={17} color="#4cda7e"/>} label="¿Qué vas a sembrar?" hint="Elige el cultivo principal de tu parcela" color="#4cda7e"/>
        <VisualSelect options={CULTIVO_OPTS} value={cultivo} onChange={setCultivo}/>
      </div>
      <div>
        <FieldLabel icon={<CloudRain size={17} color="#5ec8f2"/>} label="¿Cómo vas a regar?" hint="Elige la temporada de riego" color="#5ec8f2"/>
        <VisualSelect options={CICLO_OPTS} value={ciclo} onChange={setCiclo}/>
      </div>
      <div>
        <FieldLabel icon={<Droplets size={17} color="#5ec8f2"/>} label="Agua necesaria por día" hint="Litros que necesita tu parcela (deja 0 si no sabes)" color="#5ec8f2"/>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <div className="ant-input-wrap" style={{ flex: 1 }}>
            <span className="ant-input-prefix"><Droplets size={14}/></span>
            <input className="ant-input" type="number" placeholder="Ej. 800"/>
          </div>
          <span className="j" style={{ color: T.muted, fontSize: 13, whiteSpace: 'nowrap' }}>litros / día</span>
        </div>
        <div style={{ marginTop: 8, background: 'rgba(94,200,242,.06)', borderRadius: 8, padding: '8px 12px', border: '1px solid rgba(94,200,242,.12)', display: 'flex', gap: 7, alignItems: 'center' }}>
          <AlertCircle size={13} color="#5ec8f2" style={{ flexShrink: 0 }}/>
          <span className="j" style={{ fontSize: 11, color: T.muted }}>Si no sabes, el sistema calculará una cantidad recomendada según el tamaño de tu parcela.</span>
        </div>
      </div>
      <div>
        <FieldLabel icon={<Pencil size={16} color={T.muted}/>} label="Notas del terreno (opcional)" color={T.muted}/>
        <textarea className="ant-textarea" rows={2} placeholder="Ej: hay una cerca al norte, el terreno tiene piedras..."/>
      </div>
    </div>
  );
}

function StepDistancias() {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }} className="page-in">
      <div style={{ background: 'rgba(0,0,0,.25)', borderRadius: 12, padding: '14px 16px', border: `1px solid ${T.border}` }}>
        <div className="j" style={{ fontSize: 11, color: T.muted, textTransform: 'uppercase', letterSpacing: .5, marginBottom: 10, display: 'flex', alignItems: 'center', gap: 6 }}>
          <Ruler size={12}/> Diagrama del sistema
        </div>
        <svg viewBox="0 0 320 90" style={{ width: '100%', height: 'auto' }}>
          <rect x="10" y="28" width="52" height="36" rx="8" fill="#1c3320" stroke="#b8c240" strokeWidth="1.5"/>
          <rect x="20" y="35" width="14" height="10" rx="2" fill="#b8c24055" stroke="#b8c240" strokeWidth="1"/>
          <rect x="38" y="35" width="14" height="10" rx="2" fill="#b8c24055" stroke="#b8c240" strokeWidth="1"/>
          <rect x="20" y="48" width="14" height="10" rx="2" fill="#b8c24055" stroke="#b8c240" strokeWidth="1"/>
          <rect x="38" y="48" width="14" height="10" rx="2" fill="#b8c24055" stroke="#b8c240" strokeWidth="1"/>
          <text x="36" y="75" textAnchor="middle" fill="#8aaa90" fontSize="7" fontFamily="sans-serif">Paneles</text>
          <line x1="62" y1="46" x2="120" y2="46" stroke="#5ec8f2" strokeWidth="1.5" strokeDasharray="4,3"/>
          <polygon points="120,42 128,46 120,50" fill="#5ec8f2"/>
          <text x="95" y="38" textAnchor="middle" fill="#5ec8f2" fontSize="8" fontFamily="sans-serif">Dist. 1</text>
          <circle cx="148" cy="46" r="18" fill="#1c3320" stroke="#5ec8f2" strokeWidth="1.5"/>
          <circle cx="148" cy="46" r="8" fill="none" stroke="#5ec8f2" strokeWidth="1.2"/>
          <circle cx="148" cy="46" r="3" fill="#5ec8f2"/>
          <text x="148" y="74" textAnchor="middle" fill="#8aaa90" fontSize="7" fontFamily="sans-serif">Bomba</text>
          <line x1="166" y1="46" x2="220" y2="46" stroke="#4cda7e" strokeWidth="1.5" strokeDasharray="4,3"/>
          <polygon points="220,42 228,46 220,50" fill="#4cda7e"/>
          <text x="197" y="38" textAnchor="middle" fill="#4cda7e" fontSize="8" fontFamily="sans-serif">Dist. 2</text>
          <rect x="228" y="28" width="42" height="36" rx="8" fill="#1c3320" stroke="#4cda7e" strokeWidth="1.5"/>
          <rect x="234" y="34" width="30" height="18" rx="3" fill="#4cda7e22" stroke="#4cda7e" strokeWidth="1"/>
          <rect x="234" y="44" width="30" height="8" fill="#4cda7e44"/>
          <text x="249" y="75" textAnchor="middle" fill="#8aaa90" fontSize="7" fontFamily="sans-serif">Tanque</text>
        </svg>
      </div>
      <div>
        <FieldLabel icon={<Sun size={17} color="#b8c240"/>} label="Paneles → Bomba" hint="Metros entre los paneles y la bomba" color="#b8c240"/>
        <input type="range" min={0} max={150} defaultValue={25} style={{ marginBottom: 6 }}/>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span className="j" style={{ fontSize: 10, color: T.muted }}>0 metros</span>
          <div style={{ background: 'rgba(184,194,64,.15)', border: '1px solid rgba(184,194,64,.3)', borderRadius: 7, padding: '3px 10px' }}>
            <span className="j" style={{ fontSize: 13, color: '#b8c240', fontWeight: 800 }}>25 metros</span>
          </div>
          <span className="j" style={{ fontSize: 10, color: T.muted }}>150 metros</span>
        </div>
      </div>
      <div>
        <FieldLabel icon={<Waves size={17} color="#4cda7e"/>} label="Bomba → Tanque" hint="Metros de la bomba al tanque de agua" color="#4cda7e"/>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <div className="ant-input-wrap" style={{ flex: 1 }}>
            <span className="ant-input-prefix"><Ruler size={14}/></span>
            <input className="ant-input" type="number" placeholder="Ej. 45" defaultValue="45"/>
          </div>
          <span className="j" style={{ color: T.muted, fontSize: 13, whiteSpace: 'nowrap' }}>metros</span>
        </div>
      </div>
      <div>
        <FieldLabel icon={<Mountain size={17} color="#ffc409"/>} label="Diferencia de altura" hint="¿Cuántos metros más arriba está el tanque?" color="#ffc409"/>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <div className="ant-input-wrap" style={{ flex: 1 }}>
            <span className="ant-input-prefix"><MoveVertical size={14}/></span>
            <input className="ant-input" type="number" placeholder="Ej. 5" defaultValue="5"/>
          </div>
          <span className="j" style={{ color: T.muted, fontSize: 13, whiteSpace: 'nowrap' }}>metros arriba</span>
        </div>
      </div>
      <div>
        <FieldLabel icon={<Cable size={17} color="#c084fc"/>} label="Tipo de tubería" color="#c084fc"/>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 8 }}>
          {[['PVC\nSch 40', '#5ec8f2'], ['PVC\nSch 80', '#c084fc'], ['HDPE', '#4cda7e']].map(([l, c], idx) => (
            <button key={l} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, padding: '11px 6px', borderRadius: 10, border: `1px solid ${idx === 0 ? c : T.border}`, background: idx === 0 ? `${c}15` : 'rgba(0,0,0,.25)', cursor: 'pointer' }}>
              <svg width="28" height="28" viewBox="0 0 28 28" fill="none">
                <ellipse cx="14" cy="14" rx="10" ry="6" stroke={c} strokeWidth="1.8" fill={`${c}18`}/>
                <line x1="4" y1="14" x2="4" y2="20" stroke={c} strokeWidth="1.8"/>
                <line x1="24" y1="14" x2="24" y2="20" stroke={c} strokeWidth="1.8"/>
                <ellipse cx="14" cy="20" rx="10" ry="6" stroke={c} strokeWidth="1.8" fill={`${c}10`}/>
              </svg>
              <span className="j" style={{ fontSize: 11, fontWeight: 700, color: T.text, textAlign: 'center', whiteSpace: 'pre-line', lineHeight: 1.2 }}>{l}</span>
            </button>
          ))}
        </div>
      </div>
      <div style={{ background: 'rgba(0,77,110,.12)', borderRadius: 10, padding: '12px 14px', border: '1px solid rgba(0,77,110,.25)', display: 'flex', gap: 11, alignItems: 'center' }}>
        <div style={{ width: 44, height: 44, borderRadius: 10, background: 'rgba(0,77,110,.25)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
          <Zap size={22} color="#5ec8f2"/>
        </div>
        <div>
          <div className="j" style={{ color: T.text, fontSize: 13, fontWeight: 800 }}>Cable recomendado: 10 AWG</div>
          <div className="j" style={{ color: T.muted, fontSize: 11, marginTop: 2 }}>Para la distancia indicada, este cable es el más seguro y eficiente.</div>
        </div>
      </div>
    </div>
  );
}

function StepEquipo({ bomba, setBomba }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }} className="page-in">
      <div>
        <FieldLabel icon={<Cpu size={17} color="#5ec8f2"/>} label="¿Qué tan grande es tu bomba?" hint="Elige según el tamaño de tu terreno" color="#5ec8f2"/>
        <VisualSelect options={BOMBA_OPTS} value={bomba} onChange={setBomba}/>
      </div>
      <div>
        <FieldLabel icon={<Sun size={17} color="#ffc409"/>} label="Paneles solares necesarios" hint="Calculado según tu bomba y horas de sol" color="#ffc409"/>
        <div style={{ background: 'rgba(0,0,0,.25)', borderRadius: 12, padding: 14, border: `1px solid ${T.border}` }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div style={{ width: 44, height: 44, borderRadius: 12, background: 'rgba(255,196,9,.15)', border: '1px solid rgba(255,196,9,.3)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <Sun size={26} color="#ffc409"/>
              </div>
              <div>
                <div className="j" style={{ color: T.text, fontSize: 22, fontWeight: 800 }}>4 <span style={{ fontSize: 13, fontWeight: 500, color: T.muted }}>paneles</span></div>
                <div className="j" style={{ color: T.muted, fontSize: 11 }}>450 Watts c/u · Total: 1,800W</div>
              </div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div className="j" style={{ fontSize: 10, color: T.muted }}>Horas de sol</div>
              <div className="j" style={{ fontSize: 20, fontWeight: 800, color: '#ffc409' }}>5.8 h</div>
            </div>
          </div>
          <div style={{ background: 'rgba(0,0,0,.3)', borderRadius: 4, height: 6, overflow: 'hidden' }}>
            <div style={{ width: '72%', height: '100%', background: 'linear-gradient(90deg,#5d6318,#7d8520)', borderRadius: 4 }}/>
          </div>
          <div className="j" style={{ fontSize: 10, color: T.muted, textAlign: 'right', marginTop: 4 }}>72% de capacidad utilizada</div>
        </div>
      </div>
      <div>
        <FieldLabel icon={<Monitor size={17} color="#c084fc"/>} label="Controlador de carga" hint="Regula la energía de los paneles hacia la bomba" color="#c084fc"/>
        <div style={{ background: 'rgba(192,132,252,.08)', borderRadius: 10, padding: '12px 14px', border: '1px solid rgba(192,132,252,.2)', display: 'flex', alignItems: 'center', gap: 12 }}>
          <div style={{ width: 44, height: 44, borderRadius: 10, background: 'rgba(192,132,252,.15)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <Monitor size={22} color="#c084fc"/>
          </div>
          <div style={{ flex: 1 }}>
            <div className="j" style={{ color: T.text, fontSize: 14, fontWeight: 800 }}>MPPT 60A</div>
            <div className="j" style={{ color: T.muted, fontSize: 11, marginTop: 2 }}>Controlador inteligente — protege y optimiza la energía solar</div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0 }}>
            <div style={{ width: 9, height: 9, borderRadius: '50%', background: T.success }}/>
            <span className="j" style={{ fontSize: 11, color: T.success, fontWeight: 700 }}>Compatible</span>
          </div>
        </div>
      </div>
      <div style={{ background: 'rgba(0,77,110,.14)', borderRadius: 12, padding: 16, border: '1px solid rgba(0,77,110,.3)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 9, marginBottom: 12 }}>
          <div style={{ width: 34, height: 34, borderRadius: 9, background: 'rgba(0,77,110,.3)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <DollarSign size={18} color="#5ec8f2"/>
          </div>
          <div className="j" style={{ fontSize: 13, fontWeight: 800, color: T.text }}>Costo estimado del equipo</div>
        </div>
        {[
          [<Sun size={12} color="#ffc409"/>,     'Paneles solares (4 × 450W)', '$14,200'],
          [<Cpu size={12} color="#5ec8f2"/>,     'Bomba sumergible 1 HP',      '$8,500' ],
          [<Monitor size={12} color="#c084fc"/>, 'Controlador MPPT 60A',       '$3,200' ],
          [<Zap size={12} color="#b8c240"/>,     'Cable + accesorios',         '$2,600' ],
        ].map(([ic, l, v]) => (
          <div key={l} style={{ display: 'flex', justifyContent: 'space-between', padding: '7px 0', borderBottom: `1px solid ${T.border}`, alignItems: 'center' }}>
            <span className="j" style={{ color: T.muted, fontSize: 12, display: 'flex', alignItems: 'center', gap: 6 }}>{ic}{l}</span>
            <span className="j mono" style={{ color: T.text, fontSize: 12, fontWeight: 700 }}>{v}</span>
          </div>
        ))}
        <div style={{ display: 'flex', justifyContent: 'space-between', padding: '12px 0 0', alignItems: 'center' }}>
          <span className="j" style={{ color: T.muted, fontSize: 12 }}>Total estimado</span>
          <div>
            <span className="j mono" style={{ color: T.text, fontSize: 24, fontWeight: 800 }}>$28,500</span>
            <span className="j" style={{ color: T.muted, fontSize: 11, marginLeft: 5 }}>MXN</span>
          </div>
        </div>
      </div>
      <div style={{ background: 'rgba(45,211,111,.07)', borderRadius: 10, padding: '14px 16px', border: '1px solid rgba(45,211,111,.2)', display: 'flex', gap: 11, alignItems: 'flex-start' }}>
        <div style={{ width: 44, height: 44, borderRadius: 10, background: 'rgba(45,211,111,.15)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
          <CheckCircle size={22} color={T.success}/>
        </div>
        <div>
          <div className="j" style={{ color: T.text, fontSize: 13, fontWeight: 800, marginBottom: 4 }}>¡Tu sistema está listo para calcular!</div>
          <div className="j" style={{ color: T.muted, fontSize: 12, lineHeight: 1.6 }}>Con este equipo podrás regar <strong style={{ color: T.text }}>1,024 m²</strong> durante <strong style={{ color: T.text }}>8 horas</strong> al día en temporada seca.</div>
        </div>
      </div>
    </div>
  );
}

export function QuestionnaireModal({ parcel, onClose, onCalculate }) {
  const [step, setStep]     = useState(0);
  const [cultivo, setCultivo] = useState('maiz');
  const [ciclo, setCiclo]   = useState('temporal');
  const [bomba, setBomba]   = useState('1hp');

  return (
    <>
      <IonHeader>
        <IonToolbar>
          <div slot="start" style={{ display: 'flex', alignItems: 'center', gap: 11, paddingLeft: 16 }}>
            <div style={{ width: 40, height: 40, borderRadius: 10, background: `${STEP_META[step].color}18`, border: `1px solid ${STEP_META[step].color}40`, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              {STEP_META[step].icon}
            </div>
            <div>
              <div className="j" style={{ fontSize: 11, color: T.muted }}>
                <MapPin size={10}/> {parcel?.name || 'Nueva Parcela'} · {parcel?.area || '—'}
              </div>
              <IonTitle style={{ padding: 0, fontSize: 16, fontWeight: 800 }}>{STEP_META[step].label}</IonTitle>
            </div>
          </div>
          <IonButtons slot="end">
            <IonButton onClick={onClose} fill="clear"><X size={15}/></IonButton>
          </IonButtons>
        </IonToolbar>
        {/* Step tabs */}
        <IonToolbar style={{ '--background': T.surf }}>
          <div style={{ display: 'flex', gap: 8, padding: '8px 16px' }}>
            {STEP_META.map((s, i) => (
              <button key={i} onClick={() => setStep(i)} style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 7, padding: '8px 10px', borderRadius: 10, cursor: 'pointer', border: `1px solid ${i === step ? s.color : T.border}`, background: i === step ? `${s.color}12` : i < step ? 'rgba(255,255,255,.04)' : 'transparent', transition: 'all .18s' }}>
                <div style={{ width: 28, height: 28, borderRadius: 8, background: i < step ? 'rgba(45,211,111,.2)' : i === step ? `${s.color}25` : 'rgba(255,255,255,.06)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                  {i < step ? <Check size={13} color={T.success}/> : s.icon}
                </div>
                <div style={{ textAlign: 'left', minWidth: 0 }}>
                  <div className="j" style={{ fontSize: 11, fontWeight: 700, color: i === step ? s.color : i < step ? T.success : T.muted, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {s.label.replace('¿', '').replace('?', '').trim()}
                  </div>
                  <div className="j" style={{ fontSize: 9, color: T.muted }}>{s.sub}</div>
                </div>
              </button>
            ))}
          </div>
        </IonToolbar>
      </IonHeader>

      <IonContent style={{ '--background': T.surf }}>
        <div style={{ padding: 20 }}>
          {step === 0 && <StepCultivo parcel={parcel} cultivo={cultivo} setCultivo={setCultivo} ciclo={ciclo} setCiclo={setCiclo}/>}
          {step === 1 && <StepDistancias/>}
          {step === 2 && <StepEquipo bomba={bomba} setBomba={setBomba}/>}
        </div>
      </IonContent>

      <IonFooter>
        <IonToolbar style={{ '--background': T.surf, padding: '4px 16px' }}>
          <IonButtons slot="start">
            {step > 0 && <button className="btn-ghost" onClick={() => setStep(s => s - 1)}><ChevronLeft size={14}/> Anterior</button>}
          </IonButtons>
          <IonButtons slot="end" style={{ gap: 8 }}>
            <button className="btn-ghost" onClick={onClose}>Cancelar</button>
            {step < 2
              ? <button className="btn-primary" style={{ minWidth: 120 }} onClick={() => setStep(s => s + 1)}>Siguiente <ChevronRight size={14}/></button>
              : <button className="btn-secondary" style={{ minWidth: 180 }} onClick={onCalculate}><Calculator size={15}/> Calcular y Ver Propuesta</button>
            }
          </IonButtons>
        </IonToolbar>
      </IonFooter>
    </>
  );
}
