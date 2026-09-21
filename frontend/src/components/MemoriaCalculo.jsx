import { IonIcon } from '@ionic/react';
import { chevronDown, refreshOutline } from 'ionicons/icons';
import Boton from './bits/Boton';
import LatticeLoader from './bits/LatticeLoader';
import './MemoriaCalculo.css';
import { Renglon, Rotulo, Nota } from './bits/Seccion';

/**
 * El cálculo entero, paso a paso.
 *
 * ── Por qué existe ──────────────────────────────────────────────────────
 *
 * Un resultado sin su derivación no se puede auditar, solo creer. Aquí van
 * las doce iteraciones mensuales y cada fórmula con sus valores YA
 * SUSTITUIDOS: quien tenga una calculadora llega al mismo número, o
 * encuentra dónde no llega.
 *
 * ── No arma nada ────────────────────────────────────────────────────────
 *
 * Los pasos vienen hechos del backend (`app/calculos/memoria.py`), que es
 * el MISMO módulo que alimenta el anexo del PDF. Si esta pantalla los
 * reconstruyera por su cuenta, tarde o temprano el papel y la aplicación
 * dirían cosas distintas del mismo cálculo — y entonces ninguno de los dos
 * serviría para auditar.
 *
 * ── Y persiste ──────────────────────────────────────────────────────────
 *
 * La memoria se deriva de `escenarios_calculados`, que el proyecto guarda.
 * Cerrar el modal y volver a abrirlo la vuelve a traer igual, porque sale
 * de lo guardado y no de un recálculo. Los proyectos anteriores a que eso
 * se guardara no tienen fuente: se les dice, en vez de enseñar una
 * pestaña vacía.
 */
const MemoriaCalculo = ({
    memoria, disponible = true, cargando = false, error = false, onReintentar,
}) => {
    // ── Falló la petición ───────────────────────────────────────────────
    //
    // Va ANTES de `cargando` a propósito. Sin este estado, "todavía no
    // llega" y "no va a llegar" se veían idénticos: un 404 dejaba
    // `memoria` en null con `cargando` todavía en true, y la pestaña se
    // quedaba en "Armando el paso a paso…" indefinidamente. Un "cargando"
    // sin salida es una pantalla muerta, y es exactamente lo que se
    // reportó ("el cómo se calculó no envía nada").
    if (error) {
        return (
            <Renglon lines="none">
                <Rotulo className="ion-text-wrap">
                    <h3>No se pudo traer el paso a paso</h3>
                    <Nota>
                        La propuesta y sus cifras están completas; lo único que
                        falló es traer el detalle del cálculo.
                    </Nota>
                </Rotulo>
                {onReintentar && (
                    <Boton slot="end" variante="claro" tam="sm" icono={refreshOutline} onClick={onReintentar}>
                        Reintentar
                    </Boton>
                )}
            </Renglon>
        );
    }
    // El proyecto SÍ tiene con qué armarla y todavía está en camino: son
    // varios kB que el listado de parcelas no manda por fila y se piden al
    // abrir esta pestaña. Sin este estado, el hueco de la espera se leía
    // como "esta propuesta no tiene memoria" —el aviso de abajo— en
    // propuestas recién calculadas.
    if (cargando && !memoria?.secciones?.length) {
        return (
            <Renglon lines="none">
                <Rotulo className="ion-text-wrap">
                    <h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <LatticeLoader soloGlifo cellSize={4} label="Armando el paso a paso" />
                        Armando el paso a paso…
                    </h3>
                    <Nota>
                        Se reconstruye desde lo que se guardó al calcular, no se
                        recalcula.
                    </Nota>
                </Rotulo>
            </Renglon>
        );
    }
    if (!disponible || !memoria?.secciones?.length) {
        return (
            <Renglon lines="none">
                <Rotulo className="ion-text-wrap">
                    <h3>Sin memoria de cálculo</h3>
                    <Nota>
                        Esta propuesta se calculó antes de que el sistema guardara
                        el detalle. Recalcularla hoy daría otros números, no los de
                        este documento. Vuelve a dimensionar la parcela para tener
                        el paso a paso.
                    </Nota>
                </Rotulo>
            </Renglon>
        );
    }

    return (
        <>
            <Renglon lines="none">
                <Rotulo className="ion-text-wrap">
                    <Nota>
                        El camino completo, desde los datos de tu parcela hasta los
                        paneles. Cada fórmula lleva los valores que de verdad
                        entraron en ella.
                    </Nota>
                </Rotulo>
            </Renglon>

            {/* Plegado por secciones: son siete bloques y unas cuarenta
                líneas. Abrir el primero por omisión evita que la pestaña
                parezca vacía al entrar. */}
            {memoria.secciones.map((s) => (
                    // <details> nativo (MecateDetalleModal.css, `.plegable`):
                    // el primero ("entradas") abierto de entrada.
                    <details key={s.clave} className="plegable" open={s.clave === 'entradas' || undefined}>
                        <summary className="renglon plegable__cabecera">
                            <span className="renglon__cuerpo">
                                <Rotulo>{s.titulo}</Rotulo>
                            </span>
                            <IonIcon className="plegable__flecha" icon={chevronDown} aria-hidden="true" />
                        </summary>

                        <div className="mem">
                            {s.descripcion && <p className="mem__intro">{s.descripcion}</p>}

                            {s.tabla && (
                                <div className="mem__scroll">
                                    <table className="mem__tabla">
                                        <thead>
                                            <tr>
                                                {s.tabla.cabecera.map((c, i) => (
                                                    <th key={c} className={i ? 'num' : undefined}>
                                                        {c}
                                                        {s.tabla.unidades?.[i] && (
                                                            <span className="mem__unidad">
                                                                {s.tabla.unidades[i]}
                                                            </span>
                                                        )}
                                                    </th>
                                                ))}
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {s.tabla.filas.map((fila, f) => (
                                                <tr
                                                    key={fila[0]}
                                                    className={f === s.tabla.destacar ? 'mem__critico' : undefined}
                                                >
                                                    {fila.map((v, i) => (
                                                        <td key={`${fila[0]}-${i}`} className={i ? 'num' : undefined}>
                                                            {v}
                                                        </td>
                                                    ))}
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            )}

                            {s.pasos?.map((p) => (
                                <div key={p.concepto} className="mem__paso">
                                    <div className="mem__concepto">{p.concepto}</div>
                                    <div className="mem__formula">{p.formula}</div>
                                    <div className="mem__sustitucion">{p.sustitucion}</div>
                                    <div className="mem__resultado">
                                        {p.resultado}
                                        {p.unidad && <span className="mem__unidad"> {p.unidad}</span>}
                                    </div>
                                    {p.nota && <div className="mem__nota">{p.nota}</div>}
                                </div>
                            ))}
                        </div>
                    </details>
                ))}
        </>
    );
};

export default MemoriaCalculo;
