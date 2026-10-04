/**
 * Cuándo prender y apagar la bomba de CADA zona, mes por mes, y lo que se
 * ahorra al hacerlo con sol.
 *
 * No calcula nada: todo viene de `app/calculos/horario_riego.py`, el mismo
 * módulo que alimenta el documento. Si la pantalla integrara la curva por su
 * cuenta, la hora de apagar de aquí y la del papel acabarían sin coincidir.
 *
 * ── Qué se comparte y qué no ─────────────────────────────────────────
 *
 * El SOL es el de la parcela: una sola gráfica de horas pico para todas las
 * zonas. Todo lo demás es de cada zona —su bomba, sus paneles, su agua, sus
 * turnos—, así que cada una lleva su tarjeta con su nombre en cada cifra.
 * Antes se enseñaba el horario de la zona abierta y parecía un horario suelto,
 * sin decir de qué bomba era.
 *
 * El SVG tiene `viewBox` fijo y escala uniforme (`meet`): sin medir la caja,
 * que dentro de un modal con `keepContentsMounted` mide 0 mientras está
 * cerrado (ver el porqué largo en DiagramaRiego.jsx).
 */
import { useEffect, useMemo, useState } from 'react';
import { IonIcon } from '@ionic/react';
import { Hueso } from './LoadingSkeletons';
import Boton from './bits/Boton';
import {
    alertCircleOutline, leafOutline, powerOutline, rainyOutline, sunnyOutline, timeOutline, waterOutline, bulbOutline,
} from 'ionicons/icons';
import { claveDeDetalle, pedirHorario } from '../utils/calculoZonas';
import './HorarioRiego.css';
import GlideSelect, { Opcion } from './bits/GlideSelect';
import { Seccion, SeccionTitulo, Renglon, Rotulo, Nota } from './bits/Seccion';
import JellyRadio from './bits/JellyRadio';
import Carousel from './bits/Carousel';

const W = 640;
const H = 220;
const M = { izq: 44, der: 14, arriba: 18, abajo: 30 };
const DESDE = 5;
const HASTA = 20;

const x = (hora) => M.izq + ((hora - DESDE) / (HASTA - DESDE)) * (W - M.izq - M.der);
const aHora = (texto) => {
    if (!texto) return null;
    const [h, m] = texto.split(':').map(Number);
    return h + m / 60;
};
const num = (v, d = 1) => (v == null ? null : Number(v).toLocaleString('es-MX', {
    maximumFractionDigits: d, minimumFractionDigits: 0,
}));
const Mayus = (t) => (t ? t.charAt(0).toUpperCase() + t.slice(1) : t);
const METODO = { goteo: 'goteo', aspersion: 'aspersión' };

function EjeHoras() {
    const marcas = [];
    for (let h = 6; h <= 19; h += 2) marcas.push(h);
    return (
        <g className="horario__eje">
            <line x1={M.izq} y1={H - M.abajo} x2={W - M.der} y2={H - M.abajo} />
            {marcas.map((h) => (
                <g key={h}>
                    <line x1={x(h)} y1={H - M.abajo} x2={x(h)} y2={H - M.abajo + 4} />
                    <text x={x(h)} y={H - M.abajo + 16} textAnchor="middle">{`${h}:00`}</text>
                </g>
            ))}
        </g>
    );
}

/** El sol del mes: la campana de irradiancia y la franja de sol fuerte. */
function DiagramaSolParcela({ sol }) {
    const curva = sol.curva ?? [];
    const maxW = Math.max(1000, ...curva.map((p) => p.irradiancia_w_m2)) * 1.1;
    const y = (w) => H - M.abajo - (w / maxW) * (H - M.arriba - M.abajo);
    const puntos = curva.map((p) => `${x(p.hora)},${y(p.irradiancia_w_m2)}`).join(' ');
    const area = curva.length
        ? `M${x(curva[0].hora)},${y(0)} L${puntos.replaceAll(' ', ' L')} L${x(curva.at(-1).hora)},${y(0)} Z`
        : '';
    const d = aHora(sol.pico_desde);
    const h = aHora(sol.pico_hasta);
    return (
        <svg className="horario__svg" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet" role="img"
             aria-label={`Sol de ${sol.nombre}: sale ${sol.salida_sol}, se pone ${sol.puesta_sol}, `
                 + `más fuerte de ${sol.pico_desde} a ${sol.pico_hasta}.`}>
            {d != null && h != null && (
                <rect className="horario__pico" x={x(d)} y={M.arriba} width={Math.max(0, x(h) - x(d))}
                      height={H - M.arriba - M.abajo} />
            )}
            <path className="horario__area" d={area} />
            <polyline className="horario__curva" points={puntos} />
            <text className="horario__eje-y" x={M.izq - 6} y={y(1000) + 4} textAnchor="end">1000 W/m²</text>
            <line className="horario__referencia" x1={M.izq} x2={W - M.der} y1={y(1000)} y2={y(1000)} />
            <EjeHoras />
            {d != null && (
                <text className="horario__marca" x={(x(d) + x(h)) / 2} y={M.arriba - 4} textAnchor="middle">
                    {`Sol fuerte ${sol.pico_desde} a ${sol.pico_hasta}`}
                </text>
            )}
            <text className="horario__marca horario__marca--suave" x={x(aHora(sol.salida_sol))} y={H - M.abajo - 6}
                  textAnchor="middle">{`Sale ${sol.salida_sol}`}</text>
            <text className="horario__marca horario__marca--suave" x={x(aHora(sol.puesta_sol))} y={H - M.abajo - 6}
                  textAnchor="middle">{`Se pone ${sol.puesta_sol}`}</text>
        </svg>
    );
}

/** Lo que dan los paneles de ESTA zona contra lo que pide su bomba. */
function DiagramaBomba({ mes, supuestos, numero }) {
    const curva = mes.curva ?? [];
    const maxW = Math.max(supuestos.potencia_bomba_w || 0, ...curva.map((p) => p.potencia_w), 1) * 1.12;
    const y = (w) => H - M.abajo - (w / maxW) * (H - M.arriba - M.abajo);
    const puntos = curva.map((p) => `${x(p.hora)},${y(p.potencia_w)}`).join(' ');
    const area = curva.length
        ? `M${x(curva[0].hora)},${y(0)} L${puntos.replaceAll(' ', ' L')} L${x(curva.at(-1).hora)},${y(0)} Z`
        : '';
    const arranque = aHora(mes.arranque);
    const apagado = aHora(mes.apagado);
    return (
        <svg className="horario__svg" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet" role="img"
             aria-label={`Zona ${numero}, ${mes.nombre}: sus paneles contra lo que pide su bomba. `
                 + (mes.sin_riego ? 'No hace falta regar.'
                     : `Prender a las ${mes.arranque}, apagar a las ${mes.apagado ?? 'la puesta del sol'}.`)}>
            {arranque != null && apagado != null && (
                <rect className="horario__ventana" x={x(arranque)} y={M.arriba}
                      width={Math.max(0, x(apagado) - x(arranque))} height={H - M.arriba - M.abajo} />
            )}
            <path className="horario__area" d={area} />
            <polyline className="horario__curva" points={puntos} />
            <line className="horario__bomba" x1={M.izq} x2={W - M.der}
                  y1={y(supuestos.potencia_bomba_w)} y2={y(supuestos.potencia_bomba_w)} />
            {mes.umbral_potencia_w != null && (
                <line className="horario__umbral" x1={M.izq} x2={W - M.der}
                      y1={y(mes.umbral_potencia_w)} y2={y(mes.umbral_potencia_w)} />
            )}
            <text className="horario__eje-y" x={M.izq - 6} y={y(supuestos.potencia_bomba_w) + 4} textAnchor="end">
                {`${Math.round(supuestos.potencia_bomba_w)} W`}
            </text>
            <EjeHoras />
            {arranque != null && (
                <text className="horario__marca" x={x(arranque)} y={M.arriba - 4} textAnchor="middle">
                    {`Prender ${mes.arranque}`}
                </text>
            )}
            {apagado != null && (
                <text className="horario__marca" x={x(apagado)} y={M.arriba + 12} textAnchor="middle">
                    {`Apagar ${mes.apagado}`}
                </text>
            )}
        </svg>
    );
}

/** El agua que lleva sacada la bomba de ESTA zona, y dónde se apaga. */
function DiagramaAgua({ mes, numero }) {
    const curva = mes.curva ?? [];
    const demanda = mes.demanda_m3_dia || 0;
    const maxM3 = Math.max(demanda, ...curva.map((p) => p.agua_m3 ?? 0), 0.1) * 1.18;
    const y = (m3) => H - M.abajo - (m3 / maxM3) * (H - M.arriba - M.abajo);
    const puntos = curva.map((p) => `${x(p.hora)},${y(p.agua_m3 ?? 0)}`).join(' ');
    const apagado = aHora(mes.apagado);
    const media = aHora(mes.apagado_si_llovio_media);
    return (
        <svg className="horario__svg" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet" role="img"
             aria-label={`Zona ${numero}, ${mes.nombre}: ${num(demanda)} metros cúbicos al día, `
                 + `se completan a las ${mes.apagado ?? 'la puesta del sol'}.`}>
            <line className="horario__demanda" x1={M.izq} x2={W - M.der} y1={y(demanda)} y2={y(demanda)} />
            <text className="horario__eje-y" x={M.izq - 6} y={y(demanda) + 4} textAnchor="end">
                {`${num(demanda)} m³`}
            </text>
            <line className="horario__demanda horario__demanda--media" x1={M.izq} x2={W - M.der}
                  y1={y(demanda / 2)} y2={y(demanda / 2)} />
            <text className="horario__eje-y" x={M.izq - 6} y={y(demanda / 2) + 4} textAnchor="end">
                {`${num(demanda / 2)} m³`}
            </text>
            <polyline className="horario__agua" points={puntos} />
            {media != null && (
                <>
                    <line className="horario__apagar horario__apagar--media" x1={x(media)} x2={x(media)}
                          y1={y(demanda / 2)} y2={H - M.abajo} />
                    <text className="horario__marca horario__marca--suave" x={x(media)} y={y(demanda / 2) - 6}
                          textAnchor="end">{`Si llovió la mitad: ${mes.apagado_si_llovio_media}`}</text>
                </>
            )}
            {apagado != null && (
                <>
                    <line className="horario__apagar" x1={x(apagado)} x2={x(apagado)} y1={M.arriba} y2={H - M.abajo} />
                    <circle className="horario__punto" cx={x(apagado)} cy={y(demanda)} r="5" />
                    <text className="horario__marca" x={x(apagado)} y={M.arriba - 4} textAnchor="middle">
                        {`Apagar ${mes.apagado}`}
                    </text>
                </>
            )}
            <EjeHoras />
        </svg>
    );
}

function TarjetaZona({ zona, mesNum, conVarias, resaltada = false }) {
    const h = zona.horario;
    const titulo = conVarias ? `Zona ${zona.numero}` : 'Tu bomba';
    if (!h) {
        return (
            <Seccion className="horario__zona">
                <SeccionTitulo><Rotulo>{titulo}</Rotulo></SeccionTitulo>
                <Renglon lines="none">
                    <Rotulo className="ion-text-wrap">
                        <Nota>Sin ubicación o sin potencia calculada no hay con qué armar el horario de esta zona.</Nota>
                    </Rotulo>
                </Renglon>
            </Seccion>
        );
    }
    const mes = h.meses.find((m) => m.mes === mesNum) ?? h.meses[0];
    const s = h.supuestos ?? {};
    const conAspersion = h.metodo === 'aspersion';
    const deZona = conVarias ? ` de la Zona ${zona.numero}` : '';
    return (
        <Seccion className={`horario__zona${resaltada && conVarias ? ' horario__zona--vista' : ''}`}>
            <SeccionTitulo>
                <Rotulo>{`${titulo} · riego por ${METODO[h.metodo] ?? h.metodo}`}</Rotulo>
            </SeccionTitulo>
            {mes.sin_riego ? (
                <Renglon lines="none">
                    <IonIcon slot="start" icon={leafOutline} color="success" />
                    <Rotulo className="ion-text-wrap">
                        {`En ${mes.nombre} la lluvia cubre lo que pide el cultivo${deZona}. No prendas esta bomba.`}
                    </Rotulo>
                </Renglon>
            ) : (
                <>
                    <Renglon lines="full">
                        <IonIcon slot="start" icon={powerOutline} color="success" />
                        <Rotulo className="ion-text-wrap">
                            {`Prende la bomba${deZona}`}
                            <Nota>
                                {mes.desde_primera_agua
                                    ? ' en cuanto saque agua: este mes hace falta todo el sol del día, y lo primero sale con poca fuerza'
                                    : (conAspersion
                                        ? ' cuando el sol le da para que el aspersor lance su chorro'
                                        : ' cuando el sol le da para que la cinta reparta parejo')}
                            </Nota>
                        </Rotulo>
                        <Nota slot="end" className="mono horario__hora">{mes.arranque ?? mes.salida_sol}</Nota>
                    </Renglon>
                    <Renglon lines="full">
                        <IonIcon slot="start" icon={timeOutline} color="danger" />
                        <Rotulo className="ion-text-wrap">
                            {`Apágala`}
                            {/* ── En qué se MIRA, no en qué se calcula ──────
                                Decía "al completar 6.7 m³, aunque siga
                                habiendo sol". Reportado: "sigo pensando que
                                esto es poco entendible […] es más fácil
                                hablar de esa forma", pidiendo que hable de
                                mirar el cielo y de cuánta lluvia cayó.

                                Y con razón: nadie tiene un contador de
                                metros cúbicos en el pozo, así que el
                                umbral no era una instrucción, era el
                                resultado de la cuenta. La instrucción es la
                                HORA —que ya va a la derecha de esta misma
                                fila— y el motivo. Los m³ del día siguen
                                estando, en "Cuánto hace falta", que es
                                donde se leen como cifra y no como orden.

                                El "si llovió tanto…" va en su propia fila
                                más abajo (`horario__lluvia`), con los
                                milímetros, los litros por metro cuadrado y
                                la hora alternativa. Aquí solo se enlaza
                                para que las dos se lean como una sola
                                instrucción. */}
                            <Nota>
                                {mes.apagado
                                    ? ' a esa hora ya cayó toda el agua del día. Aunque el sol siga'
                                      + ' alto, no la dejes más: de ahí en adelante solo encharca y'
                                      + ' lava la tierra'
                                    : ' al ponerse el sol: un día claro no alcanza para toda el agua de este mes'}
                                {mes.apagado && mes.no_regar_si_llueve_mm
                                    ? '. Y antes de prenderla, mira el cielo: si llovió, abajo dice cuánto cambia'
                                    : ''}
                            </Nota>
                        </Rotulo>
                        <Nota slot="end" className="mono horario__hora">{mes.apagado ?? mes.puesta_sol}</Nota>
                    </Renglon>
                    {mes.horas_bombeo != null && (
                        <Renglon lines="full">
                            <IonIcon slot="start" icon={waterOutline} color="primary" />
                            <Rotulo className="ion-text-wrap">
                                Tiempo de riego
                                <Nota>{mes.turnos > 1 ? `, repartido en ${mes.turnos} turnos` : ', todo de una vez'}</Nota>
                            </Rotulo>
                            <Nota slot="end" className="mono horario__hora">{`${num(mes.horas_bombeo, 1)} h`}</Nota>
                        </Renglon>
                    )}
                    {mes.horario_turnos?.length > 1 && (
                        <div className="horario__turnos" role="table" aria-label={`Turnos${deZona} en ${mes.nombre}`}>
                            <div className="horario__turno horario__turno--cabeza" role="row">
                                <span role="columnheader">Turno</span>
                                <span role="columnheader">Abre</span>
                                <span role="columnheader">Cierra</span>
                                <span role="columnheader">Dura</span>
                            </div>
                            {mes.horario_turnos.map((t) => (
                                <div key={t.turno} className="horario__turno" role="row">
                                    <span role="cell">{t.turno}</span>
                                    <span role="cell" className="mono">{t.desde}</span>
                                    <span role="cell" className="mono">{t.hasta}</span>
                                    <span role="cell" className="mono">{`${t.minutos} min`}</span>
                                </div>
                            ))}
                            <Nota className="horario__pie ion-text-wrap">
                                {`Cada turno riega ${num(mes.horario_turnos[0].m3, 2)} m³. Los primeros duran más porque a esa hora el sol da menos.`}
                            </Nota>
                            {/* Qué ES un turno: "turnos" a secas no se
                                entendía (reportado). */}
                            <Nota className="horario__pie ion-text-wrap">
                                Un turno es un grupo de aspersores o mangueras que se abren
                                juntos: la bomba no da agua para todos a la vez, así que se
                                riega por partes, una tras otra, cerrando una llave y abriendo
                                la siguiente.
                            </Nota>
                        </div>
                    )}
                    <Renglon lines="none" className="horario__lluvia">
                        <IonIcon slot="start" icon={rainyOutline} color="primary" />
                        <Rotulo className="ion-text-wrap">
                            <strong>{`Si llovió ${num(mes.no_regar_si_llueve_mm)} mm o más`}</strong>
                            {' en las últimas 24 horas, no prendas esta bomba hoy. '}
                            <Nota>
                                {`Son ${num(mes.lluvia_litros_m2)} litros por cada metro cuadrado`}
                                {mes.lluvia_pone_m3 ? `: sobre lo sembrado${deZona}, unos ${num(mes.lluvia_pone_m3)} m³ que ya dejó la lluvia` : ''}
                                {'. '}
                                {mes.apagado_si_llovio_media
                                    && `Si llovió la mitad (${num(mes.lluvia_media_mm)} mm), riega solo la mitad: apágala a las ${mes.apagado_si_llovio_media} en vez de las ${mes.apagado ?? mes.puesta_sol}. `}
                                {/* Cómo se miden esos milímetros. Estaba solo
                                    en los consejos del PDF
                                    (horario_riego.py::_consejos): en pantalla
                                    se pedía leer una cifra sin decir con qué
                                    aparato. */}
                                {'Para medirlos basta un vaso recto de boca ancha al descubierto: '}
                                {'los milímetros que junte en el fondo son los milímetros de lluvia.'}
                            </Nota>
                        </Rotulo>
                    </Renglon>
                </>
            )}

            <div className="horario__lamina">
                <p className="horario__titulo">{`Sus paneles y cuándo prender${conVarias ? ` · Zona ${zona.numero}` : ''}`}</p>
                <DiagramaBomba mes={mes} supuestos={s} numero={zona.numero} />
                <ul className="horario__leyenda">
                    <li><span className="horario__muestra horario__muestra--curva" />Lo que dan sus paneles a cada hora</li>
                    <li><span className="horario__muestra horario__muestra--bomba" />Lo que pide la bomba para dar todo su caudal</li>
                    <li><span className="horario__muestra horario__muestra--umbral" />
                        {conAspersion ? 'Desde aquí el aspersor lanza su chorro' : 'Desde aquí la cinta reparte parejo'}
                    </li>
                    <li><span className="horario__muestra horario__muestra--ventana" />De prender a apagar</li>
                </ul>
            </div>

            {!mes.sin_riego && (
                <div className="horario__lamina">
                    <p className="horario__titulo">{`Agua del día y hora de apagar${conVarias ? ` · Zona ${zona.numero}` : ''}`}</p>
                    <DiagramaAgua mes={mes} numero={zona.numero} />
                    <Nota className="horario__pie ion-text-wrap">
                        La línea azul es el agua que lleva sacada la bomba. Donde toca la línea verde
                        de arriba se completa el día y se apaga; la de en medio es la mitad, para un
                        día en que ya llovió algo.
                        {mes.agua_sin_presion_m3 > 0 && (mes.desde_primera_agua
                            ? ` De esa agua, ${num(mes.agua_sin_presion_m3)} m³ salen al principio con poca fuerza.`
                            : ` Antes de prenderla, la bomba ya podría sacar ${num(mes.agua_sin_presion_m3)} m³ sin fuerza: si tienes tanque, llénalo en ese rato.`)}
                    </Nota>
                </div>
            )}

            <SeccionTitulo><Rotulo>{`Todo el año${deZona}`}</Rotulo></SeccionTitulo>
            <div className="horario__anio" role="table" aria-label={`Horario de todo el año${deZona}`}>
                <div className="horario__fila horario__fila--cabeza" role="row">
                    <span role="columnheader">Mes</span>
                    <span role="columnheader">Prender</span>
                    <span role="columnheader">Apagar</span>
                    <span role="columnheader">Agua</span>
                    <span role="columnheader">No regar si llovió</span>
                </div>
                {h.meses.map((m) => (
                    <div key={m.mes} role="row"
                         className={`horario__fila${m.mes === mes.mes ? ' horario__fila--actual' : ''}`}>
                        <span role="cell">{Mayus(m.nombre)}</span>
                        <span role="cell" className="mono">{m.sin_riego ? 'Sin riego' : (m.arranque ?? m.salida_sol)}</span>
                        <span role="cell" className="mono">{m.sin_riego ? 'No se riega' : (m.apagado ?? 'Al ponerse el sol')}</span>
                        <span role="cell" className="mono">{m.sin_riego ? '0 m³' : `${num(m.demanda_m3_dia)} m³`}</span>
                        <span role="cell" className="mono">{m.sin_riego ? 'No aplica' : `${num(m.no_regar_si_llueve_mm)} mm`}</span>
                    </div>
                ))}
            </div>
        </Seccion>
    );
}

const HorarioRiego = ({ resumen, escenario = 'neutro', mesCritico = null, zonaVista = null }) => {
    const mesHoy = new Date().getMonth() + 1;
    const [mesElegido, setMesElegido] = useState(null);
    const [estado, setEstado] = useState({ clave: null, datos: null, error: null });
    const [soloZona, setSoloZona] = useState('todas');
    const clave = resumen ? claveDeDetalle(resumen, 'horario', escenario) : null;

    useEffect(() => {
        if (!clave) return undefined;
        let vivo = true;
        pedirHorario(resumen, escenario)
            .then((datos) => { if (vivo) setEstado({ clave, datos, error: null }); })
            .catch((err) => {
                if (vivo) setEstado({ clave, datos: null, error: err?.data?.error || err?.message || 'No se pudo traer el horario.' });
            });
        return () => { vivo = false; };
        // eslint-disable-next-line react-hooks/exhaustive-deps -- `clave` ya resume resumen y escenario
    }, [clave]);

    const datos = estado.clave === clave ? estado.datos : null;
    const error = estado.clave === clave ? estado.error : null;
    const zonas = useMemo(() => (datos?.zonas ?? []), [datos]);
    const conVarias = zonas.length > 1;
    const mesNum = mesElegido ?? mesHoy;
    const sol = datos?.sol?.find((m) => m.mes === mesNum) ?? datos?.sol?.[0] ?? null;
    const todo = datos?.apagar_todo?.find((m) => m.mes === mesNum) ?? null;

    if (error) {
        return (
            <Renglon lines="none">
                <IonIcon slot="start" icon={alertCircleOutline} color="danger" />
                <Rotulo className="ion-text-wrap"><Nota color="danger">{error}</Nota></Rotulo>
            </Renglon>
        );
    }
    if (!datos) {
        return (
            <Renglon lines="none">
                <span className="esqueleto__textos">
                    <Hueso ancho="60%" alto={14} />
                    <Hueso ancho="85%" alto={11} />
                </span>
            </Renglon>
        );
    }
    const visibles = soloZona === 'todas' ? zonas : zonas.filter((z) => String(z.numero) === soloZona);

    return (
        <div className="horario">
            <Renglon lines="none">
                <GlideSelect label="Mes" labelPlacement="stacked" value={mesNum}
                           onIonChange={(e) => setMesElegido(Number(e.detail.value))}>
                    {(datos.sol ?? []).map((m) => (
                        <Opcion key={m.mes} value={m.mes}>
                            {Mayus(m.nombre)}
                            {m.mes === mesHoy ? ' (este mes)' : ''}
                            {m.mes === mesCritico ? ' (el que más pide)' : ''}
                        </Opcion>
                    ))}
                </GlideSelect>
            </Renglon>

            {sol && (
                <div className="horario__lamina">
                    <p className="horario__titulo">{`El sol de tu parcela en ${sol.nombre}${conVarias ? ' · igual para todas las zonas' : ''}`}</p>
                    <DiagramaSolParcela sol={sol} />
                    <Nota className="horario__pie ion-text-wrap">
                        {`Sale a las ${sol.salida_sol} y se pone a las ${sol.puesta_sol}. Da más fuerte de ${sol.pico_desde} a ${sol.pico_hasta}: `}
                        {`son ${num(sol.hsp)} horas de sol pleno contadas juntas. Es un día claro típico, no un pronóstico: nublado, todo se corre más tarde.`}
                    </Nota>
                </div>
            )}

            {conVarias && todo && (
                <Seccion>
                    <Renglon lines="full">
                        <IonIcon slot="start" icon={sunnyOutline} color="warning" />
                        <Rotulo className="ion-text-wrap">
                            {`Toda la parcela en ${sol?.nombre ?? ''}`}
                            <Nota>
                                {todo.primera
                                    ? ` La primera bomba en prender es la de la Zona ${todo.primera_zona} (${todo.primera}); la última en apagarse, la de la Zona ${todo.ultima_zona} (${todo.ultima}). Después de las ${todo.ultima} todo queda apagado.`
                                    : ' Este mes ninguna zona necesita riego.'}
                            </Nota>
                        </Rotulo>
                    </Renglon>
                    <Renglon lines="none">
                        <JellyRadio
                            etiqueta="Zona del horario"
                            value={soloZona}
                            onChange={(v) => setSoloZona(String(v))}
                            items={[
                                { value: 'todas', label: 'Todas' },
                                ...zonas.map((z) => ({ value: String(z.numero), label: `Zona ${z.numero}` })),
                            ]}
                        />
                    </Renglon>
                </Seccion>
            )}

            {visibles.map((z) => (
                <TarjetaZona key={z.numero} zona={z} mesNum={mesNum} conVarias={conVarias}
                             resaltada={z.numero === zonaVista} />
            ))}

            {/* Los consejos, uno por tarjeta (bits/Carousel): se leen de uno
                en uno y no hace falta verlos juntos; en lista eran un bloque
                de texto al final que nadie terminaba de leer. */}
            {(zonas[0]?.horario?.consejos ?? []).length > 0 && (
                <section className="horario__consejos" aria-label="Consejos">
                    <p className="horario__consejos-titulo">Consejos</p>
                    <Carousel
                        etiqueta="Consejos de riego"
                        items={zonas[0].horario.consejos.map((c, i) => ({ id: i, description: c, icon: bulbOutline }))}
                    />
                </section>
            )}

            {/* Sin "Lo que ahorras regando con sol" (kWh, CO₂ frente a la
                red): el servidor ya no manda `ecologico` — se retiró con la
                sección del documento, ver calculos/horario_riego.py. */}
            {conVarias && soloZona !== 'todas' && (
                <Boton variante="claro" tam="sm" onClick={() => setSoloZona('todas')}>Ver todas las zonas</Boton>
            )}
        </div>
    );
};

export default HorarioRiego;
