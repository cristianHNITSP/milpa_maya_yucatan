/**
 * "Otra forma de regar": la misma zona por aspersión, a más presión.
 *
 * El catálogo calcula con el punto BAJO de la ficha de cada aspersor (el de
 * menos energía). Con muchas piezas chicas y muchos turnos, el backend
 * calcula además la zona con el punto ALTO —aspersores más separados, más
 * agua cada uno, otra bomba— y la manda en `alternativa_aspersion`
 * (backend/app/calculos/desde_parcela.py). Aquí solo se enseñan las dos
 * lado a lado y se deja elegir: no siempre conviene, y la tabla lo dice.
 *
 * CUÁNDO sale no se decide aquí: los umbrales (turnos, aspersores por turno
 * y por hectárea) son parámetros de `calculos.parametro`, editables en el
 * catálogo.
 */
import { IonIcon } from '@ionic/react';
import { alertCircleOutline, bulbOutline, checkmarkCircleOutline, swapHorizontalOutline } from 'ionicons/icons';
import Boton from './bits/Boton';
import Pastilla from './bits/Pastilla';
import { Nota } from './bits/Seccion';
import './OtraFormaDeRegar.css';

// 1 m.c.a. = 1.4219 psi: la ficha del aspersor habla en psi.
const PSI_POR_M = 1.4219;

const n = (v, d = 0) => Number(v).toLocaleString('es-MX', { maximumFractionDigits: d });
const hay = (v) => v !== null && v !== undefined && !Number.isNaN(Number(v));

// Por qué sale la tarjeta, con el umbral que se pasó.
const MOTIVOS = {
    turnos: (m) => `${n(m.valor)} turnos; el tope es ${n(m.umbral)}`,
    por_turno: (m) => `${n(m.valor)} abierto${Number(m.valor) === 1 ? '' : 's'} a la vez`,
    por_ha: (m) => `${n(m.valor)} por hectárea; el tope es ${n(m.umbral)}`,
};

// ── Lo que cambia, en palabras ────────────────────────────────────────────
// Pedido: "dar consejos, como 'mira, tu propuesta entra dentro de esto; si
// quieres menos aspersores…'". Se arma con los números de las dos columnas:
// qué se gana, qué cuesta y para quién conviene. Nada inventado: si falta
// un número, esa frase no sale.
function consejos(normal, otra, variante) {
    const lista = [];
    const pct = (a, b) => Math.round(((b - a) / a) * 100);
    if (hay(normal.piezas) && hay(otra.piezas) && otra.piezas !== normal.piezas) {
        lista.push(otra.piezas < normal.piezas
            ? { tono: 'bien', texto: `Irían ${n(otra.piezas)} aspersores en vez de ${n(normal.piezas)}: menos piezas que comprar, mover y mantener, y menos manguera en el terreno.` }
            : { tono: 'ojo', texto: `Irían ${n(otra.piezas)} aspersores en vez de ${n(normal.piezas)}.` });
    }
    if (hay(normal.turnos) && hay(otra.turnos) && otra.turnos !== normal.turnos) {
        lista.push(otra.turnos < normal.turnos
            ? { tono: 'bien', texto: `Se riega en ${n(otra.turnos)} turnos en vez de ${n(normal.turnos)}: terminas antes cada día.` }
            : { tono: 'ojo', texto: `Se riega en ${n(otra.turnos)} turnos en vez de ${n(normal.turnos)}: el riego del día dura más.` });
    }
    if (hay(normal.cdt_m) && hay(otra.cdt_m) && otra.cdt_m > normal.cdt_m) {
        const paneles = hay(normal.potencia_fv_kwp) && hay(otra.potencia_fv_kwp)
            ? ` y los paneles de ${n(normal.potencia_fv_kwp, 1)} a ${n(otra.potencia_fv_kwp, 1)} kWp` : '';
        lista.push({ tono: 'ojo', texto: `A cambio, cada aspersor pide más presión: la bomba sube de ${n(normal.cdt_m)} a ${n(otra.cdt_m)} m de carga${paneles}.` });
    }
    if (hay(normal.costo_total_mxn) && hay(otra.costo_total_mxn) && normal.costo_total_mxn > 0) {
        const d = otra.costo_total_mxn - normal.costo_total_mxn;
        if (Math.abs(d) >= 1) {
            lista.push(d > 0
                ? { tono: 'ojo', texto: `Cuesta unos $${n(d)} más (${pct(normal.costo_total_mxn, otra.costo_total_mxn)} % arriba).` }
                : { tono: 'bien', texto: `Cuesta unos $${n(-d)} menos (${-pct(normal.costo_total_mxn, otra.costo_total_mxn)} % abajo).` });
        }
    }
    const masCara = hay(normal.costo_total_mxn) && hay(otra.costo_total_mxn) && otra.costo_total_mxn > normal.costo_total_mxn;
    const consejo = variante === 'pesados'
        ? 'Conviene en un terreno grande y abierto, sin viento fuerte, si prefieres muy pocas piezas. Si el viento es común o cuidas el presupuesto, quédate con la de siempre.'
        : (masCara
            ? 'Conviene si prefieres menos aspersores y menos turnos y puedes pagar una bomba mayor. Si cuidas el presupuesto, quédate con la de siempre: tu propuesta actual ya riega bien.'
            : 'Te sale igual o más barato con menos piezas: vale la pena probarla.');
    return { lista, consejo };
}

const FILAS = [
    ['Aspersores', (r) => `${n(r.piezas)}${hay(r.por_ha) ? `, ${n(r.por_ha)} por ha` : ''}`],
    ['Uno cada', (r) => (hay(r.marco_m) ? `${n(r.marco_m, 1)} m` : null)],
    ['Turnos', (r) => (hay(r.turnos)
        ? `${n(r.turnos)}${hay(r.por_turno) ? `, de ${n(r.por_turno)} a la vez` : ''}` : null)],
    ['Presión de diseño', (r) => (hay(r.presion_emisor_m)
        ? `${n(r.presion_emisor_m * PSI_POR_M)} psi` : null)],
    ['Carga de la bomba', (r) => (hay(r.cdt_m) ? `${n(r.cdt_m)} m` : null)],
    ['Paneles', (r) => (hay(r.potencia_fv_kwp) ? `${n(r.potencia_fv_kwp, 1)} kWp` : null)],
    ['Costo total', (r) => (!r.hay_bomba
        ? 'Sin bomba en el catálogo'
        : (hay(r.costo_total_mxn) ? `$${n(r.costo_total_mxn)}` : null))],
];

// Los textos de cada variante. `alta`: los mismos aspersores a la presión
// alta de su ficha. `pesados`: "regar más fuerte" con aspersores pesados
// (cañones), su propio apartado (`aspersores_pesados` del backend), que solo
// llega si caben en el terreno y alguna bomba los mueve.
const TEXTOS = {
    alta: {
        usando: (z) => `${z ? `Zona ${z}: ` : ''}riegas a más presión`,
        ofrece: (z) => `Otra forma de regar${z ? ` la Zona ${z}` : ''}`,
        notaUsando: 'Elegiste los aspersores a la presión alta de su ficha: llegan más lejos, así que van menos y más separados, pero cada uno pide más agua y la bomba sube.',
        notaOfrece: 'Los mismos aspersores a la presión alta de su ficha llegan más lejos: irían menos y más separados. A cambio cada uno pide más agua, así que la bomba abre menos a la vez y necesita más carga.',
        columna: 'A más presión',
    },
    pesados: {
        usando: (z) => `${z ? `Zona ${z}: ` : ''}riegas con aspersores pesados`,
        ofrece: (z) => `¿Quieres regar más fuerte?${z ? ` Zona ${z}` : ''}`,
        notaUsando: 'Elegiste aspersores pesados (cañones): muy pocos, con mucho alcance y mucha agua cada uno. Se riega uno por turno y la bomba trabaja a más presión.',
        notaOfrece: 'Con aspersores pesados (cañones) irían muy pocos, cada uno mojando un círculo grande. Pide una bomba más fuerte y se riega uno por turno; con viento el riego queda menos parejo. Solo sale cuando tu terreno es lo bastante grande para que su agua caiga en el cultivo.',
        columna: 'Aspersores pesados',
    },
};

export default function OtraFormaDeRegar({ alternativa, zona, onElegir, eligiendo = false, variante = 'alta' }) {
    if (!alternativa?.actual || !alternativa?.otra) return null;
    const texto = TEXTOS[variante] ?? TEXTOS.alta;
    const usandoAlta = Boolean(alternativa.usando_alta ?? alternativa.usando);
    const { motivos = [], actual, otra } = alternativa;
    // Las columnas siempre en el mismo orden (la de siempre a la izquierda),
    // se esté usando una u otra; la que está en uso va resaltada.
    const [normal, alta] = usandoAlta ? [otra, actual] : [actual, otra];
    const puedeUsar = Boolean(otra.hay_bomba);
    const { lista, consejo } = consejos(normal, alta, variante);

    return (
        <section className="otra-forma lq-enter" aria-labelledby="otra-forma-titulo">
            <div className="otra-forma__cabeza">
                <IonIcon icon={swapHorizontalOutline} color="primary" aria-hidden="true" />
                <h3 id="otra-forma-titulo" className="otra-forma__titulo">
                    {usandoAlta ? texto.usando(zona) : texto.ofrece(zona)}
                </h3>
            </div>

            <Nota>
                {usandoAlta ? texto.notaUsando : texto.notaOfrece}
            </Nota>

            {motivos.length > 0 && (
                <p className="otra-forma__rotulo">Por qué te lo sugerimos</p>
            )}
            {motivos.length > 0 && (
                <div className="otra-forma__motivos">
                    {motivos.map((m) => (
                        <Pastilla key={m.motivo} className="chip-tint chip-tint--warning">
                            {(MOTIVOS[m.motivo] ?? (() => m.motivo))(m)}
                        </Pastilla>
                    ))}
                </div>
            )}

            <div className="otra-forma__scroll">
                <table className="otra-forma__tabla">
                    <thead>
                        <tr>
                            <td className="otra-forma__esquina" />
                            <th scope="col" className={usandoAlta ? undefined : 'otra-forma__actual'}>La de siempre</th>
                            <th scope="col" className={usandoAlta ? 'otra-forma__actual' : undefined}>{texto.columna}</th>
                        </tr>
                    </thead>
                    <tbody>
                        {FILAS.map(([etiqueta, valor]) => {
                            const a = valor(normal);
                            const b = valor(alta);
                            if (a === null && b === null) return null;
                            return (
                                <tr key={etiqueta}>
                                    <th scope="row">{etiqueta}</th>
                                    <td className={!usandoAlta ? 'otra-forma__actual' : undefined}>{a ?? 'Sin dato'}</td>
                                    <td className={usandoAlta ? 'otra-forma__actual' : undefined}>{b ?? 'Sin dato'}</td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>

            {/* Sin marca ni modelo: nombrarlos es recomendar mercancía (la
                lista con tiendas está en "Ver los equipos que cumplen"). */}
            {lista.length > 0 && (
                <>
                    <p className="otra-forma__rotulo">{usandoAlta ? 'Lo que cambió' : 'Si eliges esta'}</p>
                    <ul className="otra-forma__consejos">
                        {lista.map((c) => (
                            <li key={c.texto} className={`otra-forma__consejo otra-forma__consejo--${c.tono}`}>
                                <IonIcon icon={c.tono === 'bien' ? checkmarkCircleOutline : alertCircleOutline} aria-hidden="true" />
                                <span>{c.texto}</span>
                            </li>
                        ))}
                    </ul>
                    {!usandoAlta && <p className="otra-forma__veredicto"><IonIcon icon={bulbOutline} aria-hidden="true" /><span>{consejo}</span></p>}
                </>
            )}
            {!puedeUsar && (
                <Nota>Con el catálogo de hoy no hay bomba para esa forma; cuando la haya se podrá elegir.</Nota>
            )}

            {onElegir && puedeUsar && (
                <div className="otra-forma__acciones">
                    <Boton variante={usandoAlta ? 'claro' : 'principal'} tam="sm" cargando={eligiendo}
                        onClick={() => onElegir(!usandoAlta)}>
                        {usandoAlta ? 'Volver a la de siempre y recalcular' : 'Usar esta y recalcular'}
                    </Boton>
                </div>
            )}
        </section>
    );
}
