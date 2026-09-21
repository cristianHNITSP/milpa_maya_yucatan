/**
 * Una cifra clave: Spotlight Card (luz que sigue al cursor o al dedo) con su
 * Glass Icon, la cifra que cuenta hasta su valor y el rótulo. Decidido con
 * el usuario para "los elementos que muestran datos en Mi Resumen" (y los
 * de Administración, que son los mismos).
 *
 *   · `valor` numérico: la cifra CUENTA hasta él (bits/CountUp.jsx), con
 *     `decimales`, `prefijo` y `sufijo`.
 *   · `texto`: una cifra ya armada que no tiene sentido contar ("$1.2M").
 *   · Sin dato: "Sin dato" apagado y SIN unidad ("Sin dato mm/año" se lee
 *     como cero en esas unidades).
 *   · `cargando`: el esqueleto de la cifra, no un "Sin dato" que mentiría.
 *
 * `RejillaKpi` las junta en una hoja a ras del borde (KpiCard.css).
 */
import { Children, cloneElement, isValidElement } from 'react';
import { Hueso } from './LoadingSkeletons';
import SpotlightCard from './bits/SpotlightCard';
import CountUp from './bits/CountUp';
import { GlassIcon } from './bits/GlassIcons';
import './KpiCard.css';

const vacio = (v) => v === null || v === undefined || v === '' || (typeof v === 'number' && !Number.isFinite(v));

// Sin `decimales` explícitos, los que traiga el propio valor (HSP 5.23 → 2).
const decimalesDe = (v) => {
    const parte = String(v).split('.')[1];
    return parte ? Math.min(parte.length, 3) : 0;
};

// Sin número de columnas: caben las que caben con un ancho mínimo legible
// por loseta (KpiCard.css). `min` lo cambia para una hoja concreta.
export function RejillaKpi({ children, etiqueta, min, tarjetas = false }) {
    // Cada loseta sabe su puesto (`--kpi-i`) para entrar escalonada.
    // `tarjetas`: losetas sueltas con su margen (Mi Perfil), en vez de la
    // hoja a ras del borde de Mi Resumen y Administración.
    let i = 0;
    return (
        <div className={`kpi-rejilla${tarjetas ? ' kpi-rejilla--tarjetas' : ''}`} role="group" aria-label={etiqueta} style={min ? { '--kpi-min': min } : undefined}>
            {Children.map(children, (c) => (isValidElement(c) ? cloneElement(c, { indice: i++ }) : c))}
        </div>
    );
}

const KpiCard = ({ icon, color = 'primary', valor, texto, decimales, prefijo = '', sufijo = '', unit, label, cargando = false, indice = 0, sinDato }) => {
    const hayNumero = !vacio(valor);
    const hayDato = hayNumero || !vacio(texto);
    return (
        <SpotlightCard as="article" className="kpi-loseta" style={{ '--kpi-i': indice }}>
            <GlassIcon icon={icon} color={color} tam="2.25rem" />
            <div className="kpi-loseta__cifra">
                {cargando ? <Hueso ancho={44} alto={26} /> : (
                <span className={`kpi-loseta__valor${hayDato ? '' : ' kpi-loseta__valor--vacio'}`}>
                    {hayNumero
                        ? <CountUp to={valor} decimales={decimales ?? decimalesDe(valor)} prefijo={prefijo} sufijo={sufijo} />
                        : (hayDato ? texto : 'Sin dato')}
                </span>
                )}
                {!cargando && hayDato && unit && <span className="kpi-loseta__unidad">{unit}</span>}
            </div>
            <p className="kpi-loseta__rotulo">{label}</p>
            {/* Por qué falta la cifra, cuando se sabe: "Sin dato" a secas no
                dice si es un fallo o que no hay equipo que calce. */}
            {!cargando && !hayDato && sinDato && <p className="kpi-loseta__porque">{sinDato}</p>}
        </SpotlightCard>
    );
};

export default KpiCard;
