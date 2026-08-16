import { useMemo, useState } from 'react';
import {
    IonCard,
    IonCardContent,
    IonGrid,
    IonRow,
    IonCol,
    IonIcon,
    IonLabel,
    IonNote,
    IonText,
    IonList,
    IonListHeader,
    IonItem,
    IonProgressBar,
    IonToggle,
    IonBadge,
    IonButton,
    IonButtons,
    IonAlert,
    IonToolbar,
    IonSegment,
    IonSegmentButton,
} from '@ionic/react';
import {
    peopleOutline,
    leafOutline,
    documentTextOutline,
    flashOutline,
    cashOutline,
    sunnyOutline,
    waterOutline,
    hardwareChipOutline,
    gridOutline,
    buildOutline,
    locationOutline,
    timeOutline,
    personAddOutline,
    statsChartOutline,
} from 'ionicons/icons';
import AppLayout from '../components/AppLayout';
import RequiereCuenta from '../components/ui/RequiereCuenta';
import { useAuth } from '../context/AuthContext';
import { SkeletonKpis, SkeletonList } from '../components/LoadingSkeletons';
import { useSimulatedLoad } from '../hooks/useSimulatedLoad';
import { dashboard } from './data/dashboard.data';
import { usuarioResumen } from './data/miResumen.data';

// El estilo del toolbar de segmentos vive en CSS, no aquí: cambia según el modo
// (iOS = tarjeta flotante con pill; Material = barra a ancho completo con
// subrayado). Ver index.css (común + html.ios) y theme/material.css (html.md),
// y §5.3 del sistema de diseño. La clase `.toolbar-segment` que usan esos
// selectores la añade Ionic sola a todo IonToolbar que contenga un IonSegment.

const { kpis, usuarios: usuariosSeed, proyectosPorEstado, porCultivo, porMunicipio, catalogo, auditoria } = dashboard;
const totalProyectos = proyectosPorEstado.reduce((s, e) => s + e.cantidad, 0);
const maxCultivo = Math.max(...porCultivo.map((c) => c.parcelas));
const maxMunicipio = Math.max(...porMunicipio.map((m) => m.parcelas));

const rolColor = { admin: 'primary', tecnico: 'success', consultor: 'medium' };

// La gestión de usuarios y la auditoría son operación global: solo admin.
// Técnico solo ve la operación (proyectos, parcelas, catálogo).
const esAdmin = usuarioResumen.rol === 'admin';
const SEGMENTOS = [
    { value: 'operacion', label: 'Operación', icon: statsChartOutline },
    ...(esAdmin
        ? [
            { value: 'usuarios', label: 'Usuarios', icon: peopleOutline },
            { value: 'auditoria', label: 'Auditoría', icon: timeOutline },
        ]
        : []),
];

// Tamaños tipográficos en rem: el ajuste "Tamaño de texto" de Accesibilidad
// reescala el font-size de la raíz, y un px fijo se lo salta (§12 del sistema
// de diseño). Los paddings SÍ siguen en px a propósito: alinean la card con el
// margen de 16px de las listas inset y no deben moverse con la escala.
const kpiValue = { fontSize: '1.375rem', fontWeight: 700, lineHeight: 1.1, fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums' };
const kpiLabel = { fontSize: '0.75rem' };
// IonCol trae su propio padding responsivo (cambia por breakpoint vía
// --ion-grid-column-padding-*). Fijamos un valor en px inline, que gana por
// especificidad sobre esas variables y queda igual en cualquier dispositivo.
const kpiColStyle = { padding: 6, margin: 0, '--ion-grid-column-padding': '6px' };
// El borde de la card (grid padding 10px + col padding 6px = 16px) debe
// coincidir con el margen de 16px de las listas inset (ion-list[inset] en
// index.css), para que ambas cajas blancas queden alineadas al mismo borde.
// paddingTop/Bottom en 0: el vertical del grid también es responsivo por
// defecto (--ion-grid-padding-*) y no lo necesitamos aquí.
const kpiGridStyle = { paddingTop: 0, paddingBottom: 0, paddingLeft: 10, paddingRight: 10 };

const KpiCard = ({ icon, color, value, unit, label }) => (
    <IonCard className="ion-no-margin" style={{ height: '100%' }}>
        {/* ion-no-padding + padding fijo en px: el --padding-* por defecto de
            IonCardContent usa unidades relativas y escala con el breakpoint/
            tamaño de fuente, dando un padding inconsistente entre pantallas. */}
        <IonCardContent className="ion-no-padding" style={{ padding: 14 }}>
            <IonIcon icon={icon} color={color} style={{ fontSize: '1.25rem' }} aria-hidden="true" />
            <div style={{ marginTop: 6 }}>
                <IonText><span style={kpiValue}>{value}</span></IonText>{' '}
                {unit && <IonText color="medium">{unit}</IonText>}
            </div>
            <IonText color="medium"><p className="ion-no-margin" style={kpiLabel}>{label}</p></IonText>
        </IonCardContent>
    </IonCard>
);

const AdminResumenPage = () => {
    // La lista de usuarios es el estado autoritativo: los conteos se derivan de aquí.
    const [usuarios, setUsuarios] = useState(usuariosSeed);
    const { esInvitado, puedeAdministrar } = useAuth();
    const [mostrarAlta, setMostrarAlta] = useState(false);
    const [segmento, setSegmento] = useState('operacion');
    const [cargando, handleRefresh] = useSimulatedLoad();

    const activos = useMemo(() => usuarios.filter((u) => u.activo).length, [usuarios]);
    const inactivos = usuarios.length - activos;
    const totalUsuarios = usuarios.length;

    // Alta o baja de un usuario (activar / desactivar).
    const toggleActivo = (id) =>
        setUsuarios((prev) => prev.map((u) => (u.id === id ? { ...u, activo: !u.activo } : u)));

    // Alta de un usuario nuevo desde el prompt.
    const altaUsuario = ({ nombre, email, rol }) => {
        const nombreLimpio = (nombre || '').trim();
        if (!nombreLimpio) return;
        const rolLimpio = ['admin', 'tecnico', 'consultor'].includes((rol || '').trim().toLowerCase())
            ? rol.trim().toLowerCase()
            : 'consultor';
        setUsuarios((prev) => [
            ...prev,
            {
                id: `USR-${String(prev.length + 1).padStart(3, '0')}`,
                nombre: nombreLimpio,
                email: (email || '').trim(),
                rol: rolLimpio,
                activo: true,
            },
        ]);
    };

    // Guardia por ROL, no solo por cuenta. La pestaña ya está oculta para quien
    // no puede entrar (MainTabs), pero la ruta sigue existiendo: sin esto, un
    // enlace directo a /admin cargaría el panel entero.
    //
    // Nota para cuando haya backend: esto solo decide qué se PINTA. El filtro
    // real por rol lo tiene que imponer la API en cada endpoint — el cliente es
    // manipulable y no puede ser la única barrera.
    if (!puedeAdministrar) {
        return (
            <AppLayout title="Administración">
                <RequiereCuenta
                    titulo="Solo para personal"
                    mensaje={esInvitado
                        ? 'Este panel es para el equipo técnico y de administración de SIMDES.'
                        : 'Tu cuenta no tiene acceso a este panel. Pide a un administrador que te dé permiso.'}
                    // Con cuenta ya iniciada, volver al login no arregla nada:
                    // el problema es el permiso, no la sesión.
                    accion={esInvitado}
                />
            </AppLayout>
        );
    }

    return (
        <AppLayout title="Administración" onRefresh={handleRefresh} loading={cargando}>
            {/* KPIs de plataforma */}
            {cargando ? (
                <SkeletonKpis count={esAdmin ? 9 : 7} size="4" />
            ) : (
                <IonGrid style={kpiGridStyle}>
                    <IonRow className="lq-stagger">
                        <IonCol size="4" style={kpiColStyle}>
                            <KpiCard icon={leafOutline} color="success" value={kpis.parcelas} label="Parcelas" />
                        </IonCol>
                        <IonCol size="4" style={kpiColStyle}>
                            <KpiCard icon={documentTextOutline} color="primary" value={kpis.proyectos} label="Proyectos" />
                        </IonCol>
                        <IonCol size="4" style={kpiColStyle}>
                            <KpiCard icon={flashOutline} color="warning" value={kpis.potenciaFvKwp} unit="kWp" label="Potencia prop." />
                        </IonCol>
                        <IonCol size="4" style={kpiColStyle}>
                            <KpiCard icon={cashOutline} color="success" value={`$${(kpis.inversionMxn / 1e6).toFixed(1)}M`} label="Inversión" />
                        </IonCol>
                        <IonCol size="4" style={kpiColStyle}>
                            <KpiCard icon={documentTextOutline} color="medium" value={kpis.reportes} label="Reportes" />
                        </IonCol>
                        <IonCol size="4" style={kpiColStyle}>
                            <KpiCard icon={sunnyOutline} color="warning" value={kpis.hspRegion} unit="HSP" label="Media región" />
                        </IonCol>
                        <IonCol size="4" style={kpiColStyle}>
                            <KpiCard icon={waterOutline} color="primary" value={kpis.et0Region} unit="mm" label="ET0 región" />
                        </IonCol>
                        {esAdmin && (
                            <>
                                <IonCol size="4" style={kpiColStyle}>
                                    <KpiCard icon={peopleOutline} color="primary" value={totalUsuarios} label="Usuarios" />
                                </IonCol>
                                <IonCol size="4" style={kpiColStyle}>
                                    <KpiCard icon={peopleOutline} color="success" value={activos} label="Activos" />
                                </IonCol>
                            </>
                        )}
                    </IonRow>
                </IonGrid>
            )}

            {/* Toolbar de segmentos: divide operación / usuarios / auditoría según el rol */}
            <IonToolbar>
                <IonSegment
                    value={segmento}
                    onIonChange={(e) => setSegmento(e.detail.value)}
                >
                    {SEGMENTOS.map((s) => (
                        <IonSegmentButton key={s.value} value={s.value}>
                            <IonIcon icon={s.icon} />
                            <IonLabel>{s.label}</IonLabel>
                        </IonSegmentButton>
                    ))}
                </IonSegment>
            </IonToolbar>

            {/* La barra de progreso de la pantalla NO vive aquí: va pegada a la
                barra de navegación (AppLayout loading={...} → AppHeader), que es
                donde la ponen iOS y Material. Colgada de este toolbar —que es de
                CONTENIDO, el de los segmentos— se leía como si estuviera
                cargando el segmento en vez de la pantalla. */}

            {/* Operación: proyectos, cultivos, municipios, catálogo (técnico + admin) */}
            {segmento === 'operacion' && (
                cargando ? (
                    <>
                        <SkeletonList title="Proyectos por estado" rows={proyectosPorEstado.length} />
                        <SkeletonList title="Parcelas por cultivo" rows={porCultivo.length} />
                        <SkeletonList title="Parcelas por municipio" rows={porMunicipio.length} />
                        <SkeletonList title="Catálogo de componentes" rows={3} />
                    </>
                ) : (
                    <>
                        <IonList inset>
                            <IonListHeader>
                                <IonLabel>Proyectos por estado</IonLabel>
                            </IonListHeader>
                            {proyectosPorEstado.map((e, i) => (
                                <IonItem key={e.estado} lines={i === proyectosPorEstado.length - 1 ? 'none' : 'full'}>
                                    <IonLabel>
                                        <h3>{e.estado}</h3>
                                        <IonProgressBar value={e.cantidad / totalProyectos} color={e.color} style={{ marginTop: 8 }} />
                                    </IonLabel>
                                    <IonNote slot="end" color={e.color} style={{ fontSize: '1.125rem', fontWeight: 700 }}>
                                        {e.cantidad}
                                    </IonNote>
                                </IonItem>
                            ))}
                        </IonList>

                        <IonList inset>
                            <IonListHeader>
                                <IonLabel>Parcelas por cultivo</IonLabel>
                            </IonListHeader>
                            {porCultivo.map((c, i) => (
                                <IonItem key={c.cultivo} lines={i === porCultivo.length - 1 ? 'none' : 'full'}>
                                    <IonIcon slot="start" icon={leafOutline} color="success" />
                                    <IonLabel>
                                        <h3>{c.cultivo}</h3>
                                        <IonProgressBar value={c.parcelas / maxCultivo} color="success" style={{ marginTop: 8 }} />
                                    </IonLabel>
                                    <IonNote slot="end">{c.parcelas}</IonNote>
                                </IonItem>
                            ))}
                        </IonList>

                        <IonList inset>
                            <IonListHeader>
                                <IonLabel>Parcelas por municipio</IonLabel>
                            </IonListHeader>
                            {porMunicipio.map((m, i) => (
                                <IonItem key={m.municipio} lines={i === porMunicipio.length - 1 ? 'none' : 'full'}>
                                    <IonIcon slot="start" icon={locationOutline} color="primary" />
                                    <IonLabel>
                                        <h3>{m.municipio}</h3>
                                        <IonProgressBar value={m.parcelas / maxMunicipio} color="primary" style={{ marginTop: 8 }} />
                                    </IonLabel>
                                    <IonNote slot="end">{m.parcelas}</IonNote>
                                </IonItem>
                            ))}
                        </IonList>

                        <IonList inset>
                            <IonListHeader>
                                <IonLabel>Catálogo de componentes</IonLabel>
                            </IonListHeader>
                            <IonItem>
                                <IonIcon slot="start" icon={hardwareChipOutline} color="medium" />
                                <IonLabel>Bombas</IonLabel>
                                <IonNote slot="end">{catalogo.bombas}</IonNote>
                            </IonItem>
                            <IonItem>
                                <IonIcon slot="start" icon={gridOutline} color="primary" />
                                <IonLabel>Paneles solares</IonLabel>
                                <IonNote slot="end">{catalogo.paneles}</IonNote>
                            </IonItem>
                            <IonItem lines="none">
                                <IonIcon slot="start" icon={buildOutline} color="medium" />
                                <IonLabel>Controladores</IonLabel>
                                <IonNote slot="end">{catalogo.controladores}</IonNote>
                            </IonItem>
                        </IonList>
                    </>
                )
            )}

            {/* Usuarios: alta / baja (solo admin) */}
            {segmento === 'usuarios' && esAdmin && (
                cargando ? (
                    <SkeletonList title="Usuarios" rows={usuarios.length} />
                ) : (
                    <IonList inset>
                        <IonListHeader>
                            <IonLabel>Usuarios</IonLabel>
                            <IonButtons slot="end">
                                <IonButton onClick={() => setMostrarAlta(true)}>
                                    <IonIcon slot="start" icon={personAddOutline} />
                                    Dar de alta
                                </IonButton>
                            </IonButtons>
                        </IonListHeader>
                        <IonItem lines="full">
                            {/* Sin separadores decorativos (§3): cada dato es su
                                propio chip, con el número en mono. */}
                            <div className="chain">
                                <span className="chain__seg">
                                    <span className="mono">{activos}</span>&nbsp;activos
                                </span>
                                <span className="chain__seg">
                                    <span className="mono">{inactivos}</span>&nbsp;inactivos
                                </span>
                                <span className="chain__seg">
                                    <span className="mono">{totalUsuarios}</span>&nbsp;en total
                                </span>
                            </div>
                        </IonItem>
                        {usuarios.map((u, i) => (
                            <IonItem key={u.id} lines={i === usuarios.length - 1 ? 'none' : 'full'}>
                                <IonLabel>
                                    <h3 style={{ fontWeight: 600 }}>{u.nombre}</h3>
                                    <IonNote>{u.email}</IonNote>
                                    <div style={{ marginTop: 4 }}>
                                        <IonBadge color={rolColor[u.rol] ?? 'medium'}>{u.rol}</IonBadge>{' '}
                                        <IonBadge color={u.activo ? 'success' : 'medium'}>
                                            {u.activo ? 'activo' : 'inactivo'}
                                        </IonBadge>
                                    </div>
                                </IonLabel>
                                <IonToggle
                                    slot="end"
                                    checked={u.activo}
                                    onIonChange={() => toggleActivo(u.id)}
                                    aria-label={`Alta o baja de ${u.nombre}`}
                                />
                            </IonItem>
                        ))}
                    </IonList>
                )
            )}

            {/* Auditoría reciente (solo admin) */}
            {segmento === 'auditoria' && esAdmin && (
                cargando ? (
                    <SkeletonList title="Auditoría reciente" rows={auditoria.length} />
                ) : (
                    <IonList inset>
                        <IonListHeader>
                            <IonLabel>Auditoría reciente</IonLabel>
                        </IonListHeader>
                        {auditoria.map((a, i) => (
                            <IonItem key={`${a.fecha}-${i}`} lines={i === auditoria.length - 1 ? 'none' : 'full'}>
                                <IonIcon slot="start" icon={timeOutline} color="medium" />
                                <IonLabel>
                                    <h3>{a.accion}</h3>
                                    <IonNote>{a.usuario}</IonNote>
                                </IonLabel>
                                <IonNote slot="end">{a.fecha}</IonNote>
                            </IonItem>
                        ))}
                    </IonList>
                )
            )}

            <IonAlert
                isOpen={mostrarAlta}
                onDidDismiss={() => setMostrarAlta(false)}
                header="Dar de alta usuario"
                inputs={[
                    { name: 'nombre', type: 'text', placeholder: 'Nombre completo' },
                    { name: 'email', type: 'email', placeholder: 'Correo' },
                    { name: 'rol', type: 'text', placeholder: 'Rol: admin, tecnico o consultor' },
                ]}
                buttons={[
                    { text: 'Cancelar', role: 'cancel' },
                    { text: 'Dar de alta', handler: (data) => altaUsuario(data) },
                ]}
            />
        </AppLayout>
    );
};

export default AdminResumenPage;
