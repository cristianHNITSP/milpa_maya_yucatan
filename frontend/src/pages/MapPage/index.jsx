import { useState, useRef, useCallback } from 'react';
import {
  IonPage, IonHeader, IonToolbar, IonButtons, IonMenuButton,
  IonContent, IonFab, IonFabButton, IonModal,
  useIonToast, useIonActionSheet,
} from '@ionic/react';
import {
  Search, Pencil, Layers, Crosshair, Ruler, Sun, Droplets, Zap,
  Plus, Edit2, X, ChevronLeft, Check, Square,
} from 'lucide-react';
import { T } from '../../tokens/theme';
import { useWindowSize } from '../../hooks/useWindowSize';
import { calcPolygon } from '../../utils/geometry';
import { EXISTING_PARCELS, SVG_W, SVG_H } from '../../constants/parcels';
import { QuestionnaireModal } from './QuestionnaireModal';
import { ProposalModal }      from './ProposalModal';

const SNAP_RADIUS = 28;

const MAP_CHIPS = [
  { k: 'solar',  icon: <Sun size={12}/>,      label: 'Solar'      },
  { k: 'bombas', icon: <Droplets size={12}/>, label: 'Bombas'     },
  { k: 'rad',    icon: <Zap size={12}/>,      label: 'Radiación'  },
  { k: 'topo',   icon: <Layers size={12}/>,   label: 'Topografía' },
];

const ptsStr = (arr) => arr.map(p => `${p.x},${p.y}`).join(' ');

export function MapPage() {
  const { mob } = useWindowSize();
  const svgRef  = useRef(null);

  const [mode, setMode]           = useState('view');
  const ptsRef                    = useRef([]);
  const [pts, setPts]             = useState([]);
  const [cursor, setCursor]       = useState(null);
  const [selParcel, setSelParcel] = useState(null);
  const [newParcel, setNewParcel] = useState(null);
  const [showQ, setShowQ]         = useState(false);
  const [showProp, setShowProp]   = useState(false);
  const [chip, setChip]           = useState('solar');

  const [presentToast]       = useIonToast();
  const [presentActionSheet] = useIonActionSheet();

  const getSVGPt = useCallback((e) => {
    const el = svgRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    return {
      x: Math.max(0, Math.min(SVG_W, (clientX - rect.left) * (SVG_W / rect.width))),
      y: Math.max(0, Math.min(SVG_H, (clientY - rect.top)  * (SVG_H / rect.height))),
    };
  }, []);

  const closePoly = useCallback((curPts) => {
    const p = curPts || ptsRef.current;
    if (p.length < 3) return;
    const { area, perim } = calcPolygon(p);
    setMode('closed');
    setNewParcel({ name: 'Nueva Parcela', area: `${area.toLocaleString()} m²`, perim: `${perim} m` });
  }, []);

  const addPoint = useCallback((svgPt) => {
    const cur = ptsRef.current;
    if (cur.length >= 3) {
      const dx = svgPt.x - cur[0].x, dy = svgPt.y - cur[0].y;
      if (Math.sqrt(dx * dx + dy * dy) <= SNAP_RADIUS) { closePoly(cur); return; }
    }
    const next = [...cur, svgPt];
    ptsRef.current = next;
    setPts([...next]);
  }, [closePoly]);

  const undoPoint = (e) => { e.stopPropagation(); const next = ptsRef.current.slice(0, -1); ptsRef.current = next; setPts([...next]); };
  const resetDraw = () => { ptsRef.current = []; setPts([]); setCursor(null); setMode('view'); setNewParcel(null); };

  const onSVGClick     = (e) => { if (mode !== 'drawing') return; e.stopPropagation(); const pt = getSVGPt(e); if (pt) addPoint(pt); };
  const onSVGMouseMove = (e) => { if (mode !== 'drawing') return; const pt = getSVGPt(e); if (pt) setCursor(pt); };
  const onFirstPtClick = (e) => { e.stopPropagation(); if (mode === 'drawing' && ptsRef.current.length >= 3) closePoly(ptsRef.current); };

  const openParcelActions = (p, e) => {
    e.stopPropagation();
    if (mode !== 'view') return;
    setSelParcel(p);
    presentActionSheet({
      header:    p.name,
      subHeader: `${p.area} · ${p.perim} · ${p.status}`,
      buttons: [
        { text: 'Editar / Completar Cuestionario', icon: 'create-outline',        handler: () => { setNewParcel(p); setShowQ(true); } },
        ...(p.proposal ? [{ text: 'Ver Propuesta Guardada', icon: 'document-text-outline', handler: () => { setNewParcel(p); setShowProp(true); } }] : []),
        { text: 'Ver en el Mapa', icon: 'map-outline', handler: () => {} },
        { text: 'Cancelar', role: 'cancel' },
      ],
    });
  };

  const showSavedToast = () => presentToast({ message: 'Propuesta guardada', duration: 2600, color: 'success', position: 'top', icon: 'checkmark-circle-outline' });

  const stats    = calcPolygon(pts);
  const centroid = pts.length >= 3 ? { x: pts.reduce((s, p) => s + p.x, 0) / pts.length, y: pts.reduce((s, p) => s + p.y, 0) / pts.length } : null;
  const nearFirst = pts.length >= 3 && cursor && (() => { const dx = cursor.x - pts[0].x, dy = cursor.y - pts[0].y; return Math.sqrt(dx * dx + dy * dy) <= SNAP_RADIUS * 1.5; })();

  return (
    <IonPage>
      {/* Header con búsqueda y chips — IonMenuButton dentro de IonToolbar */}
      <IonHeader>
        <IonToolbar style={{ '--background': 'rgba(11,28,16,.97)', '--border-color': T.border }}>
          <IonButtons slot="start">
            <IonMenuButton style={{ color: T.muted }}/>
          </IonButtons>
          <div style={{ display: 'flex', alignItems: 'center', background: 'rgba(0,0,0,.3)', border: `1px solid ${T.border2}`, borderRadius: 10, padding: '0 12px', gap: 7, margin: '6px 8px 6px 0' }}>
            <Search size={13} color={T.muted}/>
            <input
              className="j"
              style={{ flex: 1, background: 'none', border: 'none', outline: 'none', color: T.text, fontSize: 13, padding: '8px 0' }}
              placeholder="Buscar parcelas o coordenadas..."
            />
          </div>
        </IonToolbar>
        <IonToolbar style={{ '--background': T.surf, '--border-color': T.border, '--min-height': '44px' }}>
          <div style={{ display: 'flex', gap: 6, padding: '6px 12px', flexWrap: 'wrap' }}>
            {MAP_CHIPS.map(c => (
              <button key={c.k} className={`chip${chip === c.k ? ' on' : ''}`} onClick={() => setChip(c.k)}>
                {c.icon}{c.label}
              </button>
            ))}
          </div>
        </IonToolbar>
      </IonHeader>

      <IonContent scrollY={false} style={{ '--background': T.bg }}>
        <div style={{ position: 'relative', width: '100%', height: '100%' }} className="page-in">

          {/* SVG Canvas */}
          <svg
            ref={svgRef}
            viewBox={`0 0 ${SVG_W} ${SVG_H}`}
            preserveAspectRatio="xMidYMid slice"
            style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', cursor: mode === 'drawing' ? 'crosshair' : 'default' }}
            onClick={onSVGClick}
            onMouseMove={onSVGMouseMove}
            onTouchMove={(e) => { e.preventDefault(); onSVGMouseMove(e); }}
            onTouchEnd={(e) => { e.preventDefault(); if (mode === 'drawing') { const pt = getSVGPt(e.changedTouches[0] || e); if (pt) addPoint(pt); } }}
          >
            <defs>
              <radialGradient id="bg1" cx="30%" cy="40%" r="55%"><stop offset="0%" stopColor="#1a3a1f" stopOpacity="0.55"/><stop offset="100%" stopColor="#0b1c10" stopOpacity="0"/></radialGradient>
              <radialGradient id="bg2" cx="70%" cy="65%" r="50%"><stop offset="0%" stopColor="#004D6E" stopOpacity="0.25"/><stop offset="100%" stopColor="#0b1c10" stopOpacity="0"/></radialGradient>
            </defs>
            <rect width={SVG_W} height={SVG_H} fill="#0b1c10"/>
            <rect width={SVG_W} height={SVG_H} fill="url(#bg1)"/>
            <rect width={SVG_W} height={SVG_H} fill="url(#bg2)"/>
            {Array.from({ length: 24 }).map((_, i) => <line key={`gv${i}`} x1={i*44} y1={0} x2={i*44} y2={SVG_H} stroke="rgba(255,255,255,.025)" strokeWidth="1"/>)}
            {Array.from({ length: 16 }).map((_, i) => <line key={`gh${i}`} x1={0} y1={i*44} x2={SVG_W} y2={i*44} stroke="rgba(255,255,255,.025)" strokeWidth="1"/>)}
            <ellipse cx="310" cy="240" rx="190" ry="130" fill="#1a3a1f" opacity="0.6"/>
            <ellipse cx="540" cy="360" rx="160" ry="110" fill="#142e18" opacity="0.5"/>
            <ellipse cx="140" cy="420" rx="130" ry="85"  fill="#1c3c22" opacity="0.45"/>
            <ellipse cx="660" cy="180" rx="110" ry="75"  fill="#163218" opacity="0.5"/>
            <path d="M190,175 L375,155 L415,215 L335,280 L190,260 Z" fill="#214422" opacity="0.35"/>

            {mode === 'view' && EXISTING_PARCELS.map(ep => (
              <g key={ep.id} style={{ cursor: 'pointer' }} onClick={(e) => openParcelActions(ep, e)}>
                <rect x={ep.cx-52} y={ep.cy-52} width={104} height={22} rx={6} fill="rgba(21,42,25,.95)" stroke={ep.status==='Activo'?'#5ec8f2':'#ffd03d'} strokeWidth="1"/>
                <circle cx={ep.cx-38} cy={ep.cy-41} r={4} fill={ep.status==='Activo'?'#2dd36f':'#ffc409'}/>
                <text x={ep.cx-28} y={ep.cy-37} fill="rgba(255,255,255,.85)" fontSize="9" fontFamily="'Plus Jakarta Sans',sans-serif" fontWeight="700">{ep.name.split('—')[0].trim().substring(0,16)}</text>
                <circle cx={ep.cx} cy={ep.cy} r={10} fill={ep.status==='Activo'?'#5ec8f2':'#ffd03d'} stroke="rgba(255,255,255,.4)" strokeWidth="2"/>
                <circle cx={ep.cx} cy={ep.cy} r={4} fill="rgba(0,0,0,.5)"/>
                <line x1={ep.cx} y1={ep.cy-28} x2={ep.cx} y2={ep.cy+28} stroke="rgba(255,255,255,.08)" strokeWidth="1" strokeDasharray="3,3"/>
                <line x1={ep.cx-28} y1={ep.cy} x2={ep.cx+28} y2={ep.cy} stroke="rgba(255,255,255,.08)" strokeWidth="1" strokeDasharray="3,3"/>
              </g>
            ))}

            {mode === 'closed' && pts.length >= 3 && <polygon points={ptsStr(pts)} fill="rgba(94,200,242,.15)" stroke="#5ec8f2" strokeWidth="2" strokeLinejoin="round"/>}
            {mode === 'drawing' && pts.length >= 2 && <polyline points={ptsStr(pts)} fill="none" stroke="#5ec8f2" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round"/>}
            {mode === 'drawing' && cursor && pts.length >= 1 && <line x1={pts[pts.length-1].x} y1={pts[pts.length-1].y} x2={cursor.x} y2={cursor.y} stroke="#5ec8f2" strokeWidth="1.5" strokeDasharray="8,5" opacity="0.55"/>}
            {mode === 'drawing' && pts.length >= 3 && cursor && <line x1={cursor.x} y1={cursor.y} x2={pts[0].x} y2={pts[0].y} stroke="#4cda7e" strokeWidth="1.5" strokeDasharray="6,4" opacity={nearFirst?0.9:0.25}/>}

            {(mode === 'drawing' || mode === 'closed') && pts.map((pt, i) => {
              const next = i < pts.length-1 ? pts[i+1] : (mode==='closed' ? pts[0] : null);
              if (!next) return null;
              const mx = (pt.x+next.x)/2, my = (pt.y+next.y)/2;
              const dx = (next.x-pt.x)*0.8, dy = (next.y-pt.y)*0.8;
              const dist = Math.round(Math.sqrt(dx*dx+dy*dy));
              return <g key={`lbl-${i}`}><rect x={mx-22} y={my-9} width={44} height={18} rx={4} fill="rgba(0,0,0,.75)"/><text x={mx} y={my+5} textAnchor="middle" fill="#5ec8f2" fontSize="10" fontFamily="'JetBrains Mono',monospace" fontWeight="700">{dist} m</text></g>;
            })}

            {pts.map((pt, i) => {
              const isFirst = i === 0, canSnap = isFirst && mode==='drawing' && pts.length>=3;
              return (
                <g key={`v${i}`} style={{ cursor: canSnap?'pointer':'default' }} onClick={canSnap ? onFirstPtClick : undefined}>
                  {canSnap && <circle cx={pt.x} cy={pt.y} r={nearFirst?22:16} fill="none" stroke="#4cda7e" strokeWidth="1.5" opacity={nearFirst?0.9:0.4} style={{ transition:'r 0.15s,opacity 0.15s' }}/>}
                  <circle cx={pt.x} cy={pt.y} r={isFirst?9:7} fill={isFirst?'#4cda7e':'#5ec8f2'} stroke="rgba(255,255,255,.8)" strokeWidth="2"/>
                  <text x={pt.x} y={pt.y-14} textAnchor="middle" fill="rgba(255,255,255,.6)" fontSize="9" fontFamily="sans-serif">{i+1}</text>
                </g>
              );
            })}

            {mode === 'drawing' && cursor && <circle cx={cursor.x} cy={cursor.y} r={5} fill="#5ec8f2" opacity="0.6" style={{ pointerEvents:'none' }}/>}
            <rect x={SVG_W/2-130} y={SVG_H-28} width={260} height={18} rx={5} fill="rgba(0,0,0,.55)"/>
            <text x={SVG_W/2} y={SVG_H-16} textAnchor="middle" fill="rgba(255,255,255,.3)" fontSize="8" fontFamily="'JetBrains Mono',monospace">20.6898°N, 88.2023°W — Yucatán, México</text>
          </svg>

          {/* Herramientas (desktop, modo view) */}
          {!mob && mode === 'view' && (
            <div style={{ position: 'absolute', top: 12, right: 12, zIndex: 20, display: 'flex', flexDirection: 'column', gap: 7 }}>
              <button className="btn-icon" style={{ width: 36, height: 36 }}><Layers size={14}/></button>
              <button className="btn-icon" style={{ width: 36, height: 36 }}><Crosshair size={14}/></button>
              <button className="btn-icon" style={{ width: 36, height: 36 }}><Ruler size={14}/></button>
            </div>
          )}

          {/* Controles de modo dibujo */}
          <div style={{ position: 'absolute', top: mob?12:14, right: mob?12:58, zIndex: 25, display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'flex-end' }}>
            {mode === 'view' && (
              <button className="btn-primary" style={{ padding: '9px 14px', fontSize: 12, boxShadow: '0 4px 18px rgba(0,77,110,.55)' }} onClick={(e) => { e.stopPropagation(); setMode('drawing'); }}>
                <Pencil size={13}/> Delimitar Parcela
              </button>
            )}
            {mode === 'drawing' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 7, alignItems: 'flex-end' }}>
                <div style={{ background: 'rgba(11,28,16,.97)', backdropFilter: 'blur(10px)', border: '1px solid #5ec8f2', borderRadius: 12, padding: '12px 14px', minWidth: mob?168:210 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 8 }}>
                    <div style={{ width: 8, height: 8, borderRadius: '50%', background: '#5ec8f2', animation: 'pulse 1s infinite' }}/>
                    <span className="j" style={{ color: '#5ec8f2', fontSize: 12, fontWeight: 800 }}>Delimitar parcela</span>
                  </div>
                  <div className="j" style={{ color: T.muted, fontSize: 11, lineHeight: 1.6, marginBottom: pts.length < 3 ? 10 : 0 }}>
                    {pts.length === 0
                      ? 'Haz clic para agregar el primer vértice'
                      : pts.length < 3
                        ? `${pts.length} punto${pts.length>1?'s':''} — agrega al menos 3`
                        : <span>Clic en el punto <span style={{ color: '#4cda7e', fontWeight: 700 }}>verde ①</span> para cerrar</span>}
                  </div>
                  {pts.length >= 2 && (
                    <div style={{ background: 'rgba(0,0,0,.3)', borderRadius: 8, padding: '8px 10px', margin: '10px 0', display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
                      {[['Área', `${stats.area.toLocaleString()} m²`], ['Perímetro', `${stats.perim} m`], ['Puntos', pts.length]].map(([l, v]) => (
                        <div key={l} style={{ textAlign: 'center' }}>
                          <div className="j" style={{ fontSize: 9, color: T.muted, textTransform: 'uppercase', marginBottom: 2 }}>{l}</div>
                          <div className="j mono" style={{ color: T.text, fontSize: 12, fontWeight: 700 }}>{v}</div>
                        </div>
                      ))}
                    </div>
                  )}
                  <div style={{ display: 'flex', gap: 7 }}>
                    <button className="btn-ghost" style={{ flex: 1, padding: '7px 4px', fontSize: 11 }} onClick={undoPoint} disabled={pts.length===0}><ChevronLeft size={11}/> Deshacer</button>
                    <button className="btn-ghost" style={{ flex: 1, padding: '7px 4px', fontSize: 11, opacity: pts.length>=3?1:.4 }} onClick={(e) => { e.stopPropagation(); if (pts.length>=3) closePoly(ptsRef.current); }}><Check size={11}/> Cerrar</button>
                  </div>
                </div>
                <button className="btn-ghost" style={{ fontSize: 11, padding: '6px 12px' }} onClick={(e) => { e.stopPropagation(); resetDraw(); }}><X size={11}/> Cancelar</button>
              </div>
            )}
          </div>

          {/* Tarjeta polígono cerrado */}
          {mode === 'closed' && centroid && newParcel && (
            <div style={{ position: 'absolute', left: `${(centroid.x/SVG_W)*100}%`, top: `${(centroid.y/SVG_H)*100}%`, transform: 'translate(-50%,-50%)', zIndex: 30 }}>
              <div style={{ background: 'rgba(11,28,16,.97)', backdropFilter: 'blur(14px)', border: `1px solid ${T.border2}`, borderRadius: 14, padding: 16, minWidth: 230, boxShadow: '0 14px 44px rgba(0,0,0,.65)', display: 'flex', flexDirection: 'column', gap: 11 }}>
                <div style={{ display: 'flex', gap: 10 }}>
                  <div style={{ flex: 1, background: 'rgba(94,200,242,.08)', borderRadius: 9, padding: '11px 8px', border: '1px solid rgba(94,200,242,.2)', textAlign: 'center' }}>
                    <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 5 }}><Square size={14} color="#5ec8f2"/></div>
                    <div className="j mono" style={{ color: T.text, fontSize: 17, fontWeight: 800, lineHeight: 1 }}>{newParcel.area}</div>
                    <div className="j" style={{ color: T.muted, fontSize: 10, marginTop: 3 }}>Área total</div>
                  </div>
                  <div style={{ flex: 1, background: 'rgba(184,194,64,.08)', borderRadius: 9, padding: '11px 8px', border: '1px solid rgba(184,194,64,.2)', textAlign: 'center' }}>
                    <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 5 }}><Ruler size={14} color="#b8c240"/></div>
                    <div className="j mono" style={{ color: T.text, fontSize: 17, fontWeight: 800, lineHeight: 1 }}>{newParcel.perim}</div>
                    <div className="j" style={{ color: T.muted, fontSize: 10, marginTop: 3 }}>Perímetro</div>
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <div style={{ width: 8, height: 8, borderRadius: '50%', background: T.success, flexShrink: 0 }}/>
                  <span className="j" style={{ fontSize: 11, color: T.muted }}>{pts.length} vértices · polígono cerrado</span>
                </div>
                <button className="btn-primary" style={{ width: '100%', padding: 11 }} onClick={(e) => { e.stopPropagation(); setShowQ(true); }}><Plus size={14}/> Crear Parcela</button>
                <button className="btn-ghost" style={{ width: '100%', padding: 8, fontSize: 11 }} onClick={(e) => { e.stopPropagation(); ptsRef.current=[...pts]; setMode('drawing'); }}><Edit2 size={11}/> Redibujar</button>
              </div>
            </div>
          )}
        </div>

        {/* FAB mobile */}
        {mode === 'view' && mob && (
          <IonFab vertical="bottom" horizontal="end" slot="fixed" style={{ marginBottom: 64 }}>
            <IonFabButton onClick={() => setMode('drawing')}>
              <Pencil size={20}/>
            </IonFabButton>
          </IonFab>
        )}

        {/* Modals */}
        <IonModal isOpen={showQ} onDidDismiss={() => setShowQ(false)} initialBreakpoint={1} breakpoints={[0, 1]}>
          <QuestionnaireModal
            parcel={newParcel || selParcel}
            onClose={() => setShowQ(false)}
            onCalculate={() => { setShowQ(false); setShowProp(true); }}
          />
        </IonModal>

        <IonModal isOpen={showProp} onDidDismiss={() => setShowProp(false)} initialBreakpoint={1} breakpoints={[0, 1]}>
          <ProposalModal
            parcel={newParcel || selParcel}
            onClose={() => { setShowProp(false); resetDraw(); }}
            onSave={() => { setShowProp(false); resetDraw(); showSavedToast(); }}
          />
        </IonModal>
      </IonContent>
    </IonPage>
  );
}
