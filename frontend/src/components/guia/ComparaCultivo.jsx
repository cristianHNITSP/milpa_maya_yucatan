/**
 * La vista previa del panel de edición de un cultivo: su curva de Kc
 * guardada (punteada, detrás) contra la que se está escribiendo, que se
 * transforma con cada número que cambia. Debajo, qué cambia en cifras.
 *
 * La guardada es la que manda el backend (`Cultivo.curva_kc()`); la nueva
 * sale del formulario con la misma regla (`formato.js::curvaDeFormulario`).
 */
import { IonIcon } from '@ionic/react';
import { arrowForwardOutline } from 'ionicons/icons';
import CountUp from '../bits/CountUp';
import Pastilla from '../bits/Pastilla';
import { Nota } from '../bits/Seccion';
import { useTheme } from '../../context/ThemeContext';
import { PALETA_CLARA, PALETA_OSCURA } from '../graficas/paleta';
import CurvaKc from './CurvaKc';
import { curvaDeFormulario, n, textoFaltaKc } from './formato';
import './Guia.css';

const ciclo = (c) => c?.etapas?.reduce((a, b) => a + b, 0) ?? null;

export default function ComparaCultivo({ item, form, editando }) {
    const { dark } = useTheme();
    // El mismo color que la curva (CurvaKc): la leyenda tiene que coincidir.
    const color = (dark ? PALETA_OSCURA : PALETA_CLARA)[0];
    const antes = item.curva_kc;
    const nueva = editando ? curvaDeFormulario(form) : antes;
    const cambios = [
        ['Ciclo', ciclo(antes), ciclo(nueva), 0, ' días'],
        ['Kc al sembrar', antes?.puntos?.[0][1], nueva?.puntos?.[0][1], 2, ''],
        ['Kc en la etapa media', antes?.puntos?.[2][1] ?? antes?.kc_plano, nueva?.puntos?.[2][1] ?? nueva?.kc_plano, 2, ''],
        ['Kc al final', antes?.puntos?.[4][1], nueva?.puntos?.[4][1], 2, ''],
    ].filter(([, a, b]) => a != null && b != null && a !== b);
    const falta = textoFaltaKc(nueva);

    return (
        <section className="guia-compara lq-enter" aria-label={`Curva de Kc de ${item.nombre}`}>
            <CurvaKc curva={nueva} anterior={editando ? antes : null} />
            {editando && (
                <div className="guia__leyenda">
                    <span className="guia-valor"><span className="guia-valor__linea guia-valor__linea--antes" />Guardada</span>
                    <span className="guia-valor"><span className="guia-valor__linea" style={{ borderTopColor: color }} />Con lo que escribes</span>
                </div>
            )}
            {falta && <Pastilla className="chip-tint chip-tint--warning">{falta}</Pastilla>}
            {cambios.map(([rotulo, a, b, dec, sufijo]) => (
                <div key={rotulo} className="guia-compara__derivado lq-enter">
                    <span>{rotulo}</span>
                    <span className="guia-compara__antes">{`${n(a, dec)}${sufijo}`}</span>
                    <IonIcon icon={arrowForwardOutline} aria-hidden="true" />
                    <strong><CountUp from={a} to={b} decimales={dec} sufijo={sufijo} duracion={0.5} /></strong>
                </div>
            ))}
            {editando && !cambios.length && !falta && (
                <Nota>Cambia los Kc o los días de una etapa y la curva se mueve aquí, contra la guardada.</Nota>
            )}
        </section>
    );
}
