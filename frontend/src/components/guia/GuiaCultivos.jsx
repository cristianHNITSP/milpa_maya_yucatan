/**
 * Guía de los cultivos: el Kc de cada uno por etapas, como lo usa el motor.
 *
 * El listado decía "Kc 1.2" y nada más; el motor, en cambio, sigue una
 * curva de cuatro etapas desde la fecha de siembra. Aquí se ve esa curva
 * —con los días de cada etapa y los tres Kc— y, si al cultivo le falta una
 * etapa, se dice que el cálculo cae al Kc medio plano todo el año (antes
 * pasaba callado). Pide su propia data: la lista completa de cultivos, con
 * `curva_kc` calculada por el backend.
 */
import { useEffect, useState } from 'react';
import { listarCatalogo } from '../../utils/catalogoAdmin';
import Pastilla from '../bits/Pastilla';
import SpotlightCard from '../bits/SpotlightCard';
import { Nota } from '../bits/Seccion';
import CurvaKc from './CurvaKc';
import { textoFaltaKc } from './formato';
import './Guia.css';

export default function GuiaCultivos() {
    const [cultivos, setCultivos] = useState(null);
    const [error, setError] = useState(null);

    useEffect(() => {
        let vivo = true;
        listarCatalogo('cultivos', { todos: true })
            .then(({ items }) => { if (vivo) setCultivos(items); })
            .catch((e) => { if (vivo) setError(e?.data?.error || e?.message || 'No se pudo cargar la guía.'); });
        return () => { vivo = false; };
    }, []);

    if (error) return <Nota>{error}</Nota>;
    if (!cultivos) return <Nota>Cargando la guía…</Nota>;

    // Los que se ofrecen primero: son los que de verdad entran en parcelas.
    const orden = [...cultivos].sort((a, b) => Number(b.activo) - Number(a.activo) || a.nombre.localeCompare(b.nombre));
    return (
        <div className="guia">
            <Nota>
                El Kc dice cuánta agua pide el cultivo frente a la referencia (pasto bien regado). No es
                fijo: sube mientras la planta crece y baja al madurar. El cálculo sigue esta curva desde
                la fecha de siembra de cada parcela; fuera del ciclo el cultivo no pide agua.
            </Nota>
            <div className="guia__tarjetas guia__tarjetas--anchas lq-stagger">
                {orden.map((c) => {
                    const falta = textoFaltaKc(c.curva_kc);
                    const dias = c.curva_kc?.etapas?.reduce((s, d) => s + d, 0);
                    return (
                        <SpotlightCard as="article" key={c.id} className="guia-tarjeta">
                            <header>
                                <h4 className="guia-tarjeta__nombre">{c.nombre}</h4>
                                {!c.activo && <Pastilla className="chip-tint">No se ofrece</Pastilla>}
                            </header>
                            <CurvaKc curva={c.curva_kc} />
                            {falta
                                ? <Pastilla className="chip-tint chip-tint--warning">{falta}</Pastilla>
                                : (
                                    <Nota>
                                        {`Ciclo de ${dias} días desde la siembra: inicial ${c.curva_kc.etapas[0]}, `
                                            + `desarrollo ${c.curva_kc.etapas[1]}, media ${c.curva_kc.etapas[2]} `
                                            + `y final ${c.curva_kc.etapas[3]}.`}
                                    </Nota>
                                )}
                        </SpotlightCard>
                    );
                })}
            </div>
        </div>
    );
}
