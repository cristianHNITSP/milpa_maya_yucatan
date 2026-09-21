/**
 * Lo que se compra, zona por zona, y cuánto suma.
 *
 * Sustituye a la pestaña "Total", que enseñaba el dimensionamiento de UNA
 * bomba regando toda la parcela: un sistema que no existe cuando hay dos
 * pozos. Lo que sí existe es la compra: dos bombas, dos arreglos, dos
 * tuberías. Aquí se dice qué lleva cada una y, al final, cuánto es todo.
 *
 * Los números vienen hechos del backend (`por_zona.compra_consolidada`): el
 * rango del total se propaga como en el costo de una zona (√Σσ²), no
 * sumando rangos, así que no se rehace aquí.
 */
import { IonIcon } from '@ionic/react';
import { cartOutline } from 'ionicons/icons';
import { Seccion, SeccionTitulo, Renglon, Rotulo, Nota } from './bits/Seccion';
import Pastilla from './bits/Pastilla';

const mxn = (v) => (v == null ? 'Sin dato' : `$${Math.round(v).toLocaleString('es-MX')}`);
const n = (v, d = 1) => (v == null ? null : Number(v).toLocaleString('es-MX', { maximumFractionDigits: d }));

function lineaDeZona(z) {
    const partes = [];
    if (z.bomba_caudal_min_m3h != null) {
        partes.push(`bomba que dé ${n(z.bomba_caudal_min_m3h, 2)} m³/h a ${n(z.bomba_carga_min_m, 1)} m`);
    }
    if (z.potencia_fv_kwp != null) partes.push(`paneles por ${n(z.potencia_fv_kwp, 2)} kWp`);
    if (z.tuberia_m != null) {
        partes.push(`${n(z.tuberia_m, 0)} m de tubería${z.tuberia_diametro_mm ? ` de ${n(z.tuberia_diametro_mm, 0)} mm` : ''}`);
    }
    if (z.aspersores) partes.push(`${z.aspersores} aspersores`);
    if (z.cinta_m) partes.push(`${n(z.cinta_m, 0)} m de cinta`);
    if (z.riel_m) partes.push(`${n(z.riel_m, 1)} m de riel`);
    if (z.turnos) partes.push(`${z.turnos} turnos`);
    return partes.join(', ');
}

const CompraPorZonas = ({ compra, escenarioEtiqueta }) => {
    if (!compra?.zonas?.length) return null;
    const t = compra.totales ?? {};
    const totalPartes = [
        `${t.bombas} bombas y ${t.controladores} controladores`,
        t.potencia_fv_kwp != null && `${n(t.potencia_fv_kwp, 2)} kWp de paneles`,
        t.tuberia_m != null && `${n(t.tuberia_m, 0)} m de tubería`,
        t.aspersores && `${t.aspersores} aspersores`,
        t.cinta_m && `${n(t.cinta_m, 0)} m de cinta`,
        t.riel_m && `${n(t.riel_m, 1)} m de riel`,
    ].filter(Boolean);
    return (
        <Seccion>
            <SeccionTitulo>
                <Rotulo>Lo que se compra para las {compra.zonas.length} zonas</Rotulo>
            </SeccionTitulo>
            <Renglon lines="full">
                <Rotulo className="ion-text-wrap">
                    <Nota>
                        Cada zona es un sistema aparte, con su bomba y sus paneles. Así queda la
                        compra con los supuestos {escenarioEtiqueta?.toLowerCase() ?? ''}.
                    </Nota>
                </Rotulo>
            </Renglon>
            {compra.zonas.map((z) => (
                <Renglon key={z.numero} lines="full">
                    <Pastilla slot="start" color="medium">{`Zona ${z.numero}`}</Pastilla>
                    <Rotulo className="ion-text-wrap">
                        <p>{lineaDeZona(z)}</p>
                    </Rotulo>
                    <Nota slot="end" className="mono">{mxn(z.costo_total_mxn)}</Nota>
                </Renglon>
            ))}
            <Renglon lines="none">
                <IonIcon slot="start" icon={cartOutline} color="success" />
                <Rotulo className="ion-text-wrap">
                    En total
                    <Nota>{` ${totalPartes.join(', ')}.`}</Nota>
                    {t.costo_rango_bajo_mxn != null && (
                        <Nota style={{ display: 'block' }}>
                            {`Lo razonable es esperar entre ${mxn(t.costo_rango_bajo_mxn)} y ${mxn(t.costo_rango_alto_mxn)}.`}
                            {t.incompleto && ' A alguna zona le falta precio: el total se queda corto.'}
                        </Nota>
                    )}
                </Rotulo>
                <Nota slot="end" color="success" style={{ fontWeight: 700 }} className="mono">
                    {mxn(t.costo_total_mxn)}
                </Nota>
            </Renglon>
        </Seccion>
    );
};

export default CompraPorZonas;
