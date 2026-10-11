/**
 * «¿Cuándo siembras?» — la temporada de siembra (backend: `TemporadaSiembra`).
 *
 * «No sé / todo el año» va primero y es el valor por omisión: el cálculo
 * supone el peor caso (el cultivo bebiendo al máximo en el mes más seco).
 * Elegir una temporada hace que el cálculo pruebe cada fecha de esa ventana
 * y se quede con la PEOR: un sistema más chico si solo se siembra con las
 * lluvias, que igual aguanta la siembra más exigente de esa temporada.
 *
 * `value`: id de la temporada o null. `onCambio(id | null)`.
 */
import { useEffect, useState } from 'react';
import { GrupoRadio, OpcionRadio } from './bits/JellyRadio';
import { Renglon, Rotulo, Nota } from './bits/Seccion';
import LatticeLoader from './bits/LatticeLoader';
import { temporadasSiembra } from '../utils/temporadasSiembra';

const TODO_EL_ANIO = 'todo';

export default function PreguntaTemporada({ value, onCambio }) {
    const [temporadas, setTemporadas] = useState(null);
    useEffect(() => {
        let vivo = true;
        temporadasSiembra().then((t) => { if (vivo) setTemporadas(t); }).catch(() => { if (vivo) setTemporadas([]); });
        return () => { vivo = false; };
    }, []);

    if (temporadas == null) {
        return (
            <Renglon lines="none">
                <LatticeLoader soloGlifo cellSize={4} slot="start" />
                <Nota>Cargando las temporadas…</Nota>
            </Renglon>
        );
    }
    return (
        <GrupoRadio
            className="pregunta-temporada"
            aria-label="Cuándo siembras"
            value={value == null ? TODO_EL_ANIO : String(value)}
            onIonChange={(e) => onCambio(e.detail.value === TODO_EL_ANIO ? null : Number(e.detail.value))}
        >
            <Renglon>
                <OpcionRadio value={TODO_EL_ANIO}>
                    <Rotulo className="ion-text-wrap">
                        <h3>No sé / todo el año</h3>
                        <Nota>Lo más seguro: el sistema aguanta aunque siembres en lo más seco.</Nota>
                    </Rotulo>
                </OpcionRadio>
            </Renglon>
            {temporadas.map((t) => (
                <Renglon key={t.id}>
                    <OpcionRadio value={String(t.id)}>
                        <Rotulo className="ion-text-wrap">
                            <h3>{t.nombre}</h3>
                            <Nota>{t.como_se_reconoce}</Nota>
                        </Rotulo>
                    </OpcionRadio>
                </Renglon>
            ))}
        </GrupoRadio>
    );
}
