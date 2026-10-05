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
import { swapHorizontalOutline } from 'ionicons/icons';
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
                            <td />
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

            {(alta.modelos?.length ?? 0) > 0 && (
                <Nota>{`${texto.columna}: ${alta.modelos.join(', ')}.`}</Nota>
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
