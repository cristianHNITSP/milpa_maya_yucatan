/**
 * El menú del filtro de capas de una parcela: qué se ve y qué no.
 *
 * Lo abre el botón de embudo de la columna de controles del mapa
 * (MapView.jsx::FiltroCapasControl). Un `IonPopover` anclado a ese botón, por
 * la misma razón que el menú de capas de datos (ver RasterCapaControl): un
 * panel propio se sale de la pantalla cuando el botón queda arriba del todo,
 * el de Ionic se recoloca solo.
 *
 * La casilla enciende y apaga; "Solo" deja esa fila y apaga el resto, que es
 * el uso que se pidió ("solo ver mecate frijol", "solo ver tuberías").
 */
import { IonPopover } from '@ionic/react';
import { eyeOutline } from 'ionicons/icons';
import { Seccion, SeccionTitulo, Renglon, Rotulo } from './bits/Seccion';
import SpringCheck from './bits/SpringCheck';
import Boton from './bits/Boton';
import { soloEste } from '../utils/filtroCapas';
import { svgDeCultivo } from '../utils/iconosCultivo';
import { cultivoPorId } from '../utils/cultivos';
import './FiltroCapasMenu.css';

export default function FiltroCapasMenu({ evento, grupos, ocultos, onCambiar, onCerrar }) {
    const secciones = [];
    for (const g of grupos) {
        const s = secciones.find((x) => x.nombre === g.seccion);
        if (s) s.filas.push(g); else secciones.push({ nombre: g.seccion, filas: [g] });
    }
    const alternar = (clave) => {
        const siguiente = { ...ocultos };
        if (siguiente[clave]) delete siguiente[clave]; else siguiente[clave] = true;
        onCambiar(siguiente);
    };
    const hayOcultos = grupos.some((g) => ocultos[g.clave]);

    // Hacia dónde crece y cuánto cabe. Con `side="left"` Ionic NO corrige el
    // borde de arriba (solo lo hace con top/bottom, ver
    // `calculateWindowAdjustment` en ion-popover): anclado por abajo al
    // botón, un menú más alto que el hueco de encima se salía de la pantalla
    // y se veía sin su cabecera (medido: top −100 px en escritorio). Se crece
    // hacia el lado con más sitio y el alto se topa a ese sitio; lo que no
    // quepa se desplaza dentro.
    const caja = evento?.target?.closest?.('button')?.getBoundingClientRect();
    const MARGEN = 12;
    const haciaArriba = caja ? caja.bottom - MARGEN : 0;
    const haciaAbajo = caja ? window.innerHeight - caja.top - MARGEN : 0;
    const crecerAbajo = haciaAbajo >= haciaArriba;
    const sitio = Math.max(haciaArriba, haciaAbajo);

    return (
        <IonPopover
            isOpen={Boolean(evento)}
            event={evento ?? undefined}
            side="left"
            alignment={crecerAbajo ? 'start' : 'end'}
            style={caja ? {
                '--max-height': `min(32rem, calc(${Math.round(sitio)}px - env(safe-area-inset-top) - env(safe-area-inset-bottom)))`,
            } : undefined}
            onDidDismiss={onCerrar}
            className="filtro-capas"
        >
            <div className="filtro-capas__cabeza">
                <h2 className="filtro-capas__titulo">Qué ver</h2>
                <Boton variante="claro" tam="sm" icono={eyeOutline} disabled={!hayOcultos} onClick={() => onCambiar({})}>
                    Ver todo
                </Boton>
            </div>
            {secciones.map((s) => (
                <Seccion key={s.nombre}>
                    <SeccionTitulo>{s.nombre}</SeccionTitulo>
                    {s.filas.map((g) => {
                        const visible = !ocultos[g.clave];
                        const cultivo = g.cultivoId != null ? cultivoPorId(g.cultivoId) : null;
                        const icono = cultivo ? svgDeCultivo(cultivo.nombre, 18) : null;
                        return (
                            <Renglon key={g.clave} lines="none" onClick={() => alternar(g.clave)}>
                                <SpringCheck
                                    slot="start"
                                    checked={visible}
                                    tam={20}
                                    aria-label={`${visible ? 'Ocultar' : 'Mostrar'} ${g.nombre}`}
                                    onIonChange={() => alternar(g.clave)}
                                />
                                <Rotulo>
                                    <span className="filtro-capas__nombre">
                                        {icono && (
                                            <span
                                                className="filtro-capas__icono"
                                                style={{ color: cultivo.color }}
                                                aria-hidden="true"
                                                // SVG propio del módulo (utils/iconosCultivo.js), no texto del usuario.
                                                dangerouslySetInnerHTML={{ __html: icono }}
                                            />
                                        )}
                                        {g.nombre}
                                    </span>
                                </Rotulo>
                                <Boton
                                    slot="end"
                                    variante="claro"
                                    tam="sm"
                                    aria-label={`Ver solo ${g.nombre}`}
                                    onClick={(e) => { e.stopPropagation(); onCambiar(soloEste(grupos, g.clave)); }}
                                >
                                    Solo
                                </Boton>
                            </Renglon>
                        );
                    })}
                </Seccion>
            ))}
        </IonPopover>
    );
}
