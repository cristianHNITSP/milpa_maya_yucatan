/**
 * Lo que tarda de verdad (generar un documento), dicho paso a paso:
 * ThoughtLine con el paso actual, el cronómetro y el rastro de pasos hechos,
 * y como glifo un StatusMark que se LLENA con el porcentaje. Sustituye al
 * texto con brillo + barra de progreso: un "generando…" que no cambia en
 * veinte segundos se lee como colgado; esto dice por dónde va y cuánto
 * lleva.
 *
 * `paso` es lo que va diciendo el servidor ("Calculando el tendido");
 * aquí se acumulan en orden para el rastro. `progreso`, 0–100; sin él
 * (`null`), el aro gira sin cifra: no se sabe cuánto falta. `extra`, una
 * nota a la derecha en lugar del porcentaje ("7 guardados").
 */
import { useState } from 'react';
import ThoughtLine from './ThoughtLine';
import StatusMark from './StatusMark';

export default function ProgresoTrabajo({ paso, progreso = 0, porOmision = 'Generando el documento', extra = null }) {
    const actual = paso || porOmision;
    // Cada paso nuevo se suma al rastro (ajustado al pintar, sin efecto).
    const [pasos, setPasos] = useState(() => [actual]);
    if (pasos[pasos.length - 1] !== actual) setPasos([...pasos, actual]);
    const conCifra = typeof progreso === 'number' && Number.isFinite(progreso);
    const pct = conCifra ? Math.max(0, Math.min(100, progreso)) : null;

    return (
        <div className="progreso-trabajo">
            <ThoughtLine
                label={`${actual}…`}
                steps={pasos.length > 1 ? pasos : []}
                collapseOnSettle={false}
                fontSize={14}
                glyph={<StatusMark status="running" progress={conCifra ? pct / 100 : undefined} size={16} strokeWidth={2.5} />}
            />
            {extra != null
                ? <span className="progreso-trabajo__pct">{extra}</span>
                : conCifra && <span className="progreso-trabajo__pct mono">{Math.round(pct)} %</span>}
        </div>
    );
}
