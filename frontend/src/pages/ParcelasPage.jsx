import { useState } from 'react';
import {
  IonPage, IonHeader, IonToolbar, IonTitle, IonContent,
  IonButtons, IonMenuButton, IonGrid, IonRow, IonCol,
  IonCard, IonCardContent, IonModal, useIonToast,
} from '@ionic/react';
import { useHistory } from 'react-router-dom';
import {
  Plus, Search, Filter, MoreVertical, MapPin, FileText,
  Edit2, Calculator, Wheat, Sprout, Leaf, Layers, Sun, Cpu, Zap,
} from 'lucide-react';
import { T } from '../tokens/theme';
import { QuestionnaireModal } from './MapPage/QuestionnaireModal';
import { ProposalModal }      from './MapPage/ProposalModal';

const CULTIVO_ICON = {
  maiz:     (s) => <Wheat   size={s} color="#b8c240" strokeWidth={1.5}/>,
  horta:    (s) => <Sprout  size={s} color="#4cda7e" strokeWidth={1.5}/>,
  frutal:   (s) => <Leaf    size={s} color="#f59e0b" strokeWidth={1.5}/>,
  pastizal: (s) => <Layers  size={s} color="#a3e635" strokeWidth={1.5}/>,
};

const PARCELAS_DATA = [
  { id: 42, name: 'Parcela Valladolid Norte', loc: 'Valladolid, Yuc.',   hp: 12.5, panels: 24, kwh: 5.8, cultivo: 'maiz',     tags: ['Maíz','Riego'],      status: 'Activo',     proposal: true,  bg: 'linear-gradient(135deg,#1a3a1f,#0e2a14)' },
  { id: 18, name: 'Rancho San Pedro',         loc: 'Tizimín, Yuc.',     hp: 8.0,  panels: 16, kwh: 6.1, cultivo: 'horta',    tags: ['Frijol'],            status: 'Evaluación', proposal: false, bg: 'linear-gradient(135deg,#1a2e0d,#0d1f08)' },
  { id: 55, name: 'Ejido Santa Elena',        loc: 'Santa Elena, Yuc.', hp: 5.5,  panels: 12, kwh: 5.9, cultivo: 'pastizal', tags: ['Pastizal','Bombeo'], status: 'Activo',     proposal: false, bg: 'linear-gradient(135deg,#0d2235,#081628)' },
];

const STATUS_BADGE = { Activo: 'badge-success', Evaluación: 'badge-warning' };

export function ParcelasPage() {
  const history = useHistory();

  const [selP, setSelP]           = useState(null);
  const [showQ, setShowQ]         = useState(false);
  const [showProp, setShowProp]   = useState(false);
  const [presentToast]            = useIonToast();

  return (
    <IonPage>
      <IonHeader>
        <IonToolbar>
          <IonButtons slot="start"><IonMenuButton/></IonButtons>
          <IonTitle>Gestión de Parcelas</IonTitle>
          <IonButtons slot="end">
            <button className="btn-primary" style={{ padding: '7px 13px', fontSize: 12, marginRight: 8 }} onClick={() => history.push('/tabs/map')}>
              <Plus size={13}/> Nueva en Mapa
            </button>
          </IonButtons>
        </IonToolbar>
      </IonHeader>

      <IonContent>
        <IonGrid>

          {/* Búsqueda + filtro */}
          <IonRow>
            <IonCol size="12">
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <div style={{ flex: 1, minWidth: 160 }}>
                  <div className="ant-input-wrap">
                    <span className="ant-input-prefix"><Search size={13}/></span>
                    <input className="ant-input" style={{ fontSize: 13 }} placeholder="Buscar parcelas..."/>
                  </div>
                </div>
                <button className="btn-ghost" style={{ padding: '9px 13px', fontSize: 12 }}><Filter size={13}/></button>
              </div>
            </IonCol>
          </IonRow>

          {/* Stats — siempre 3 columnas */}
          <IonRow>
            {[['12','Parcelas totales'],['856','Ha. gestionadas'],['3','Propuestas']].map(([v, l]) => (
              <IonCol key={l} size="4">
                <div style={{ background: T.surf2, border: `1px solid ${T.border}`, borderRadius: 10, padding: '12px 14px' }}>
                  <div className="ant-statistic">
                    <div className="ant-stat-value">{v}</div>
                    <div className="ant-stat-label">{l}</div>
                  </div>
                </div>
              </IonCol>
            ))}
          </IonRow>

          {/* Cards — 1 col móvil, 2 col tablet, 3 col desktop */}
          <IonRow>
            {PARCELAS_DATA.map(p => {
              const CultIcon = CULTIVO_ICON[p.cultivo] || CULTIVO_ICON.horta;
              return (
                <IonCol key={p.id} size="12" sizeMd="6" sizeLg="4">
                  <IonCard style={{ margin: 0 }}>
                    <div style={{ height: 120, background: p.bg, position: 'relative', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <div style={{ position: 'absolute', inset: 0, opacity: .08, backgroundImage: `radial-gradient(rgba(255,255,255,.4) 1px,transparent 1px)`, backgroundSize: '18px 18px' }}/>
                      <div style={{ position: 'relative', zIndex: 1, filter: 'drop-shadow(0 2px 12px rgba(0,0,0,.5))', opacity: .9 }}>{CultIcon(48)}</div>
                      <div style={{ position: 'absolute', top: 9, right: 9, display: 'flex', gap: 5 }}>
                        <span className={`ion-badge ${STATUS_BADGE[p.status]||'badge-medium'}`}>{p.status}</span>
                        {p.proposal && <span className="ion-badge badge-primary"><FileText size={8}/> Propuesta</span>}
                      </div>
                      <div style={{ position: 'absolute', bottom: 9, left: 9, display: 'flex', gap: 5 }}>
                        {p.tags.map(t => <span key={t} className="ion-badge badge-secondary">{t}</span>)}
                      </div>
                      <div style={{ position: 'absolute', top: 9, left: 9, background: 'rgba(0,0,0,.5)', borderRadius: 6, padding: '2px 8px' }}>
                        <span className="j" style={{ color: 'rgba(255,255,255,.7)', fontSize: 10, fontWeight: 700 }}>#{p.id}</span>
                      </div>
                    </div>
                    <IonCardContent>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 10 }}>
                        <div>
                          <h3 className="j" style={{ color: T.text, fontSize: 13, fontWeight: 800, marginBottom: 3 }}>{p.name}</h3>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 3, color: T.muted }}>
                            <MapPin size={10}/><span className="j" style={{ fontSize: 11 }}>{p.loc}</span>
                          </div>
                        </div>
                        <button className="btn-icon" style={{ width: 30, height: 30, flexShrink: 0 }} onClick={() => setSelP(p)}><MoreVertical size={13}/></button>
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 6, marginBottom: 11 }}>
                        {[
                          [<Sun size={16} color="#ffc409"/>, 'kWh/m²', p.kwh,    'Solar'   ],
                          [<Cpu size={16} color="#5ec8f2"/>, 'HP',     p.hp,     'Potencia'],
                          [<Zap size={16} color="#b8c240"/>, 'pnls',   p.panels, 'Cant.'   ],
                        ].map(([ic, u, v, l]) => (
                          <div key={l} style={{ background: 'rgba(0,0,0,.25)', borderRadius: 8, padding: '8px 6px', border: `1px solid ${T.border}`, textAlign: 'center' }}>
                            <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 4 }}>{ic}</div>
                            <div className="j" style={{ color: T.text, fontSize: 14, fontWeight: 800, lineHeight: 1 }}>{v}</div>
                            <div className="j" style={{ color: T.muted, fontSize: 9, textTransform: 'uppercase', letterSpacing: .4, marginTop: 2 }}>{u}</div>
                          </div>
                        ))}
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: 10, borderTop: `1px solid ${T.border}` }}>
                        <button className="btn-ghost" style={{ padding: '6px 11px', fontSize: 11, gap: 5 }} onClick={() => { setSelP(p); setShowQ(true); }}>
                          <Edit2 size={11}/> Editar
                        </button>
                        {p.proposal
                          ? <button className="btn-secondary" style={{ padding: '6px 11px', fontSize: 11, gap: 5 }} onClick={() => { setSelP(p); setShowProp(true); }}>
                              <FileText size={11}/> Ver Propuesta
                            </button>
                          : <button className="btn-primary" style={{ padding: '6px 11px', fontSize: 11, gap: 5 }} onClick={() => { setSelP(p); setShowQ(true); }}>
                              <Calculator size={11}/> Calcular
                            </button>
                        }
                      </div>
                    </IonCardContent>
                  </IonCard>
                </IonCol>
              );
            })}
          </IonRow>

          {/* Paginación */}
          <IonRow>
            <IonCol size="12">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: 6, borderTop: `1px solid ${T.border}` }}>
                <span className="j" style={{ color: T.muted, fontSize: 12 }}>Mostrando 3 de 12 proyectos</span>
                <div style={{ display: 'flex', gap: 7 }}>
                  <button className="btn-ghost"   style={{ padding: '7px 13px', fontSize: 12 }}>Anterior</button>
                  <button className="btn-primary" style={{ padding: '7px 13px', fontSize: 12 }}>Siguiente</button>
                </div>
              </div>
            </IonCol>
          </IonRow>

        </IonGrid>

        <IonModal isOpen={showQ} onDidDismiss={() => setShowQ(false)} initialBreakpoint={1} breakpoints={[0,1]}>
          <QuestionnaireModal parcel={selP} onClose={() => setShowQ(false)} onCalculate={() => { setShowQ(false); setShowProp(true); }}/>
        </IonModal>
        <IonModal isOpen={showProp} onDidDismiss={() => setShowProp(false)} initialBreakpoint={1} breakpoints={[0,1]}>
          <ProposalModal parcel={selP} onClose={() => setShowProp(false)} onSave={() => { setShowProp(false); presentToast({ message: 'Propuesta guardada', duration: 2600, color: 'success', position: 'top' }); }}/>
        </IonModal>
      </IonContent>
    </IonPage>
  );
}
