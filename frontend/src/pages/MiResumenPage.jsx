import { useState } from 'react';
import {
    IonAvatar,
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
    IonChip,
    IonProgressBar,
    IonSkeletonText,
    IonToolbar,
    IonSegment,
    IonSegmentButton,
} from '@ionic/react';
import {
    leafOutline,
    flashOutline,
    cashOutline,
    documentTextOutline,
    buildOutline,
    sunnyOutline,
    waterOutline,
    rainyOutline,
    layersOutline,
    hardwareChipOutline,
    gridOutline,
    alertCircleOutline,
    checkmarkCircleOutline,
} from 'ionicons/icons';
import AppLayout from '../components/AppLayout';
import RequiereCuenta from '../components/ui/RequiereCuenta';
import { useAuth } from '../context/AuthContext';
import AvatarImg from '../components/ui/AvatarImg';
import { SkeletonKpis, SkeletonList } from '../components/LoadingSkeletons';
import { useSimulatedLoad } from '../hooks/useSimulatedLoad';
import { usuarioResumen, rolLabel, climaMunicipio, reportesRecientes } from './data/miResumen.data';
import { parcelas, estadoProyectoColor } from './data/mecates.data';

// El estilo del toolbar de segmentos vive en CSS, no aquí: cambia según el modo
// (iOS = tarjeta flotante con pill; Material = barra a ancho completo con
// subrayado). Ver index.css (común + html.ios) y theme/material.css (html.md),
// y §5.3 del sistema de diseño. La clase `.toolbar-segment` que usan esos
// selectores la añade Ionic sola a todo IonToolbar que contenga un IonSegment.

// Indicadores derivados de las parcelas del usuario.
const totalParcelas = parcelas.length;
const superficieHa = parcelas.reduce((s, p) => s + p.areaM2, 0) / 10000;
const inversionTotal = parcelas.reduce((s, p) => s + p.propuesta.costoMxn, 0);
const potenciaTotal = parcelas.reduce((s, p) => s + p.propuesta.potenciaFvKwp, 0);

// Último proyecto calculado (más reciente dimensionado, para el detalle técnico).
const ultimoProyecto = parcelas.find((p) => p.estadoProyecto === 'Dimensionado') ?? parcelas[0];

// Conteo por estado de proyecto (para la barra de progreso).
const porEstado = Object.keys(estadoProyectoColor)
    .map((estado) => ({ estado, cantidad: parcelas.filter((p) => p.estadoProyecto === estado).length }))
    .filter((e) => e.cantidad > 0);

// Parcelas con datos insuficientes para calcular (vista operativa técnico/admin).
const parcelasConAlerta = parcelas.filter((p) => !p.municipio || !p.cultivo || !p.areaM2 || !p.hsp);

const reporteColor = { Propuesta: 'primary', Técnico: 'success', Resumen: 'medium' };

// Tono del chip de rol (par tintado, §4). El color vive en el chip.
const rolTono = { admin: 'primary', tecnico: 'tertiary', consultor: 'secondary' };

// Tamaños tipográficos en rem: el ajuste "Tamaño de texto" de Accesibilidad
// reescala el font-size de la raíz, y un px fijo se lo salta (§12 del sistema
// de diseño). Los paddings SÍ siguen en px a propósito: alinean la card con el
// margen de 16px de las listas inset y no deben moverse con la escala.
const kpiValue = { fontSize: '1.5rem', fontWeight: 700, lineHeight: 1.1, fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums' };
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
            <IonIcon icon={icon} color={color} style={{ fontSize: '1.375rem' }} aria-hidden="true" />
            <div style={{ marginTop: 6 }}>
                <IonText><span style={kpiValue}>{value}</span></IonText>{' '}
                {unit && <IonText color="medium">{unit}</IonText>}
            </div>
            <IonText color="medium"><p className="ion-no-margin" style={kpiLabel}>{label}</p></IonText>
        </IonCardContent>
    </IonCard>
);

// Métrica compacta del detalle de dimensionamiento.
const DatoProyecto = ({ icon, color, label, value, unit }) => (
    <IonCol size="6">
        <IonItem lines="none" className="ion-no-padding">
            <IonIcon slot="start" icon={icon} color={color} />
            <IonLabel>
                <IonNote>{label}</IonNote>
                <h3 style={{ fontWeight: 600 }}>{value}{unit && <IonText color="medium"> {unit}</IonText>}</h3>
            </IonLabel>
        </IonItem>
    </IonCol>
);

// Segmentos visibles según el rol del usuario. La vista operativa (Alertas) es
// exclusiva de técnico/admin — el consultor solo ve lectura rápida sin acciones críticas.
const puedeVerOperativo = usuarioResumen.rol === 'tecnico' || usuarioResumen.rol === 'admin';
const SEGMENTOS = [
    { value: 'resumen', label: 'Resumen', icon: leafOutline },
    { value: 'proyecto', label: 'Proyecto', icon: flashOutline },
    { value: 'clima', label: 'Clima', icon: sunnyOutline },
    { value: 'reportes', label: 'Reportes', icon: documentTextOutline },
    ...(puedeVerOperativo ? [{ value: 'alertas', label: 'Alertas', icon: alertCircleOutline }] : []),
];

const MiResumenPage = () => {
    const { esInvitado } = useAuth();
    const [segmento, setSegmento] = useState('resumen');
    const [cargando, handleRefresh] = useSimulatedLoad();

    // Sin cuenta no hay resumen: todo lo de esta pantalla (parcelas, proyectos,
    // clima de TU municipio) cuelga de un usuario. Ver ui/RequiereCuenta.
    if (esInvitado) {
        return (
            <AppLayout title="Mi Resumen">
                <RequiereCuenta
                    titulo="Necesitas una cuenta"
                    mensaje="Aquí verás el resumen de tus parcelas, tus proyectos y el clima de tu municipio."
                />
            </AppLayout>
        );
    }

    return (
        <AppLayout title="Mi Resumen" onRefresh={handleRefresh} loading={cargando}>
            {/* Saludo con rol y municipio. Igual que el resto de la página, se
                gatea con `cargando`: sin esto el avatar/nombre aparecían de
                golpe mientras las secciones de abajo seguían en skeleton. */}
            <IonList inset className="lq-enter">
                <IonItem lines="none">
                    <IonAvatar slot="start">
                        <AvatarImg alt="Avatar" src={usuarioResumen.avatar} cargando={cargando} />
                    </IonAvatar>
                    <IonLabel>
                        {cargando ? (
                            <>
                                <h2><IonSkeletonText animated style={{ width: '40%' }} /></h2>
                                <IonNote><IonSkeletonText animated style={{ width: '55%' }} /></IonNote>
                            </>
                        ) : (
                            <>
                                <h2>Hola, {usuarioResumen.nombre.split(' ')[0]}</h2>
                                <IonNote>{usuarioResumen.municipio}</IonNote>
                            </>
                        )}
                    </IonLabel>
                    {!cargando && (
                        <IonChip slot="end" className={`chip-tint chip-tint--${rolTono[usuarioResumen.rol] ?? 'primary'}`}>
                            {rolLabel[usuarioResumen.rol]}
                        </IonChip>
                    )}
                </IonItem>
            </IonList>

            {/* Toolbar de segmentos: divide las vistas de Mi Resumen */}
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

            {/* Resumen: KPIs de dimensionamiento + proyectos por estado */}
            {segmento === 'resumen' && (
                cargando ? (
                    <>
                        <SkeletonKpis count={4} />
                        <SkeletonList title="Mis proyectos" rows={porEstado.length} />
                    </>
                ) : (
                    <>
                        <IonGrid style={kpiGridStyle}>
                            <IonRow className="lq-stagger">
                                <IonCol size="6" style={kpiColStyle}>
                                    <KpiCard icon={leafOutline} color="success" value={totalParcelas} label="Parcelas" />
                                </IonCol>
                                <IonCol size="6" style={kpiColStyle}>
                                    <KpiCard icon={leafOutline} color="primary" value={superficieHa.toFixed(1)} unit="ha" label="Superficie total" />
                                </IonCol>
                                <IonCol size="6" style={kpiColStyle}>
                                    <KpiCard icon={flashOutline} color="warning" value={potenciaTotal.toFixed(1)} unit="kWp" label="Potencia propuesta" />
                                </IonCol>
                                <IonCol size="6" style={kpiColStyle}>
                                    <KpiCard icon={cashOutline} color="success" value={`$${(inversionTotal / 1000).toFixed(0)}k`} unit="MXN" label="Inversión estimada" />
                                </IonCol>
                            </IonRow>
                        </IonGrid>

                        <IonList inset>
                            <IonListHeader>
                                <IonLabel>Mis proyectos</IonLabel>
                            </IonListHeader>
                            {porEstado.map((e, i) => (
                                <IonItem key={e.estado} lines={i === porEstado.length - 1 ? 'none' : 'full'}>
                                    <IonIcon slot="start" icon={documentTextOutline} color={estadoProyectoColor[e.estado]} />
                                    <IonLabel>
                                        <h3>{e.estado}</h3>
                                        <IonProgressBar value={e.cantidad / totalParcelas} color={estadoProyectoColor[e.estado]} style={{ marginTop: 8 }} />
                                    </IonLabel>
                                    <IonNote slot="end">{e.cantidad}</IonNote>
                                </IonItem>
                            ))}
                        </IonList>
                    </>
                )
            )}

            {/* Proyecto: último proyecto calculado — detalle de dimensionamiento */}
            {segmento === 'proyecto' && (
                cargando ? (
                    <SkeletonList title="Último proyecto calculado" rows={4} />
                ) : ultimoProyecto && (
                    <IonList inset>
                        <IonListHeader>
                            <IonLabel>Último proyecto calculado</IonLabel>
                            <IonNote slot="end" style={{ paddingInlineEnd: 16 }}>
                                <IonChip color={estadoProyectoColor[ultimoProyecto.estadoProyecto]} outline>
                                    <IonLabel>{ultimoProyecto.estadoProyecto}</IonLabel>
                                </IonChip>
                            </IonNote>
                        </IonListHeader>
                        <IonItem lines="full">
                            <IonIcon slot="start" icon={leafOutline} color="success" />
                            <IonLabel>
                                <h3 style={{ fontWeight: 600 }}>{ultimoProyecto.nombre}</h3>
                                <IonNote>{ultimoProyecto.cultivo} en {ultimoProyecto.municipio}</IonNote>
                            </IonLabel>
                        </IonItem>
                        <IonGrid className="ion-padding-horizontal">
                            <IonRow>
                                <DatoProyecto icon={waterOutline} color="primary" label="Déficit hídrico" value={ultimoProyecto.propuesta.deficitM3Dia} unit="m³/día" />
                                <DatoProyecto icon={layersOutline} color="medium" label="CDT" value={ultimoProyecto.propuesta.cdtM} unit="m" />
                                <DatoProyecto icon={flashOutline} color="warning" label="Potencia FV" value={ultimoProyecto.propuesta.potenciaFvKwp} unit="kWp" />
                                <DatoProyecto icon={gridOutline} color="primary" label="Paneles" value={ultimoProyecto.propuesta.numPaneles} />
                                <DatoProyecto icon={hardwareChipOutline} color="medium" label="Bomba" value={ultimoProyecto.propuesta.bomba} />
                                <DatoProyecto icon={cashOutline} color="success" label="Costo estimado" value={`$${ultimoProyecto.propuesta.costoMxn.toLocaleString('es-MX')}`} />
                            </IonRow>
                        </IonGrid>
                    </IonList>
                )
            )}

            {/* Clima: resumen climático del municipio (promedios históricos) */}
            {segmento === 'clima' && (
                cargando ? (
                    <SkeletonList title={`Clima de ${climaMunicipio.municipio.split(',')[0]}`} rows={4} />
                ) : (
                    <IonList inset>
                        <IonListHeader>
                            <IonLabel>Clima de {climaMunicipio.municipio.split(',')[0]}</IonLabel>
                        </IonListHeader>
                        <IonGrid>
                            <IonRow>
                                <DatoProyecto icon={sunnyOutline} color="warning" label="HSP" value={climaMunicipio.hsp} unit="h" />
                                <DatoProyecto icon={waterOutline} color="primary" label="ET0" value={climaMunicipio.et0MmDia} unit="mm/día" />
                                <DatoProyecto icon={rainyOutline} color="primary" label="Precipitación" value={climaMunicipio.precipitacionMm} unit="mm/mes" />
                                <DatoProyecto icon={layersOutline} color="medium" label="Nivel freático" value={climaMunicipio.nivelFreaticoM} unit="m" />
                            </IonRow>
                        </IonGrid>
                    </IonList>
                )
            )}

            {/* Reportes: trazabilidad + mantenimiento sugerido */}
            {segmento === 'reportes' && (
                cargando ? (
                    <>
                        <SkeletonList title="Reportes recientes" rows={reportesRecientes.length} />
                        <SkeletonList title="Mantenimiento sugerido" rows={parcelas.length} />
                    </>
                ) : (
                    <>
                        <IonList inset>
                            <IonListHeader>
                                <IonLabel>Reportes recientes</IonLabel>
                            </IonListHeader>
                            {reportesRecientes.map((r, i) => (
                                <IonItem key={r.id} lines={i === reportesRecientes.length - 1 ? 'none' : 'full'}>
                                    <IonIcon slot="start" icon={documentTextOutline} color={reporteColor[r.tipo] ?? 'medium'} />
                                    <IonLabel>
                                        <h3>{r.parcela}</h3>
                                        <IonNote>{r.fecha}</IonNote>
                                    </IonLabel>
                                    <IonChip slot="end" color={reporteColor[r.tipo] ?? 'medium'} outline>
                                        <IonLabel>{r.tipo}</IonLabel>
                                    </IonChip>
                                </IonItem>
                            ))}
                        </IonList>

                        <IonList inset>
                            <IonListHeader>
                                <IonLabel>Mantenimiento sugerido</IonLabel>
                            </IonListHeader>
                            {parcelas.map((p, i) => (
                                <IonItem key={p.id} lines={i === parcelas.length - 1 ? 'none' : 'full'}>
                                    <IonIcon slot="start" icon={buildOutline} color="medium" />
                                    <IonLabel>
                                        <h3>{p.nombre}</h3>
                                        <IonNote>Limpieza de paneles</IonNote>
                                    </IonLabel>
                                    <IonChip slot="end" color="medium">
                                        <IonLabel>cada {p.mantenimientoDias} días</IonLabel>
                                    </IonChip>
                                </IonItem>
                            ))}
                        </IonList>

                        <IonNote className="ion-text-center" style={{ display: 'block', padding: '4px 16px 24px', fontSize: '0.75rem' }}>
                            El intervalo de mantenimiento es una estimación basada en la climatología del municipio.
                        </IonNote>
                    </>
                )
            )}

            {/* Alertas: vista operativa (solo técnico/admin) — parcelas sin datos suficientes */}
            {segmento === 'alertas' && puedeVerOperativo && (
                cargando ? (
                    <SkeletonList title="Alertas de parcelas" rows={2} />
                ) : (
                    <IonList inset>
                        <IonListHeader>
                            <IonLabel>Alertas de parcelas</IonLabel>
                        </IonListHeader>
                        {parcelasConAlerta.length === 0 ? (
                            <IonItem lines="none">
                                <IonIcon slot="start" icon={checkmarkCircleOutline} color="success" />
                                <IonLabel>
                                    <h3>Sin alertas</h3>
                                    <IonNote>Todas tus parcelas tienen los datos necesarios para calcular.</IonNote>
                                </IonLabel>
                            </IonItem>
                        ) : (
                            parcelasConAlerta.map((p, i) => (
                                <IonItem key={p.id} lines={i === parcelasConAlerta.length - 1 ? 'none' : 'full'}>
                                    <IonIcon slot="start" icon={alertCircleOutline} color="warning" />
                                    <IonLabel>
                                        <h3>{p.nombre}</h3>
                                        <IonNote>Faltan datos para calcular el dimensionamiento</IonNote>
                                    </IonLabel>
                                </IonItem>
                            ))
                        )}
                    </IonList>
                )
            )}
        </AppLayout>
    );
};

export default MiResumenPage;
