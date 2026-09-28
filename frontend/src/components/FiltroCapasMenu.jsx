/**
 * "Qué ver" de una parcela: qué capas se ven en el mapa y cuáles no.
 *
 * Lo abre el botón de embudo de la columna de controles del mapa
 * (MapView.jsx::FiltroCapasControl). Componentes NATIVOS de Ionic con el
 * contenido del kit (bits/): nada dibujado a mano.
 *
 *   · Teléfono: una HOJA (IonModal con `breakpoints`) que abre entera y
 *     baja a media altura con el mapa de arriba a la vista y tocable
 *     (`backdropBreakpoint`): el filtro se aplica en vivo y se ve aplicarse.
 *     Cabecera y superficie de las demás hojas de la app.
 *   · Escritorio: el POPOVER de Ionic anclado al botón, en su estilo iOS
 *     (`mode="ios"`), que es el que trae la FLECHA apuntando a lo que lo
 *     abrió. Se reportó que "no se sabe de dónde sale". Superficie sólida
 *     (FiltroCapasMenu.css).
 *
 * Cada fila es un interruptor (se aplica al momento, como en Preferencias) y
 * "Solo" deja esa capa y apaga las demás: el uso que se pidió ("solo ver
 * mecate frijol", "solo ver tuberías").
 */
import { useEffect, useRef } from 'react';
import { IonContent, IonModal, IonPopover } from '@ionic/react';
import { eyeOutline } from 'ionicons/icons';
import { Seccion, SeccionTitulo, Renglon, Rotulo, Nota } from './bits/Seccion';
import SquishSwitch from './bits/SquishSwitch';
import Boton from './bits/Boton';
import Cabecera from './bits/Cabecera';
import { useBreakpoint } from '../hooks/useBreakpoint';
import { soloEste } from '../utils/filtroCapas';
import { svgDeCultivo } from '../utils/iconosCultivo';
import { cultivoPorId } from '../utils/cultivos';
import { menosMovimiento } from '../utils/movimiento';
import './FiltroCapasMenu.css';

// Margen con el borde de la ventana: el de Ionic (POPOVER_IOS_MIN_EDGE_MARGIN).
const MARGEN = 12;
const centroDe = (r) => r.top + r.height / 2;

// Alto que cabe centrado frente al botón. Con `side="left"` Ionic no
// corrige el borde de arriba (solo lo hace con top/bottom, ver
// `calculateWindowAdjustment` en ion-popover): un menú más alto que el
// hueco se salía de la pantalla. Centrado, cabe el doble del hueco más
// corto; lo que no quepa se desplaza dentro.
const altoMax = (centro) =>
    Math.round(Math.max(220, Math.min(2 * Math.min(centro, window.innerHeight - centro) - 2 * MARGEN, 560)));

function Filas({ grupos, ocultos, onCambiar }) {
    const secciones = [];
    for (const g of grupos) {
        const s = secciones.find((x) => x.nombre === g.seccion);
        if (s) s.filas.push(g); else secciones.push({ nombre: g.seccion, filas: [g] });
    }
    const poner = (clave, visible) => {
        const siguiente = { ...ocultos };
        if (visible) delete siguiente[clave]; else siguiente[clave] = true;
        onCambiar(siguiente);
    };
    return secciones.map((s) => (
        <Seccion key={s.nombre}>
            <SeccionTitulo>{s.nombre}</SeccionTitulo>
            {s.filas.map((g) => {
                const visible = !ocultos[g.clave];
                const cultivo = g.cultivoId != null ? cultivoPorId(g.cultivoId) : null;
                const icono = cultivo ? svgDeCultivo(cultivo.nombre, 18) : null;
                return (
                    <Renglon key={g.clave} className="filtro-capas__fila">
                        {icono && (
                            <span
                                slot="start"
                                className="filtro-capas__icono"
                                style={{ color: cultivo.color }}
                                aria-hidden="true"
                                // SVG propio del módulo (utils/iconosCultivo.js), no texto del usuario.
                                dangerouslySetInnerHTML={{ __html: icono }}
                            />
                        )}
                        <Rotulo className={visible ? '' : 'filtro-capas__apagada'}>{g.nombre}</Rotulo>
                        <Boton
                            slot="end"
                            variante="claro"
                            tam="sm"
                            aria-label={`Ver solo ${g.nombre}`}
                            onClick={() => onCambiar(soloEste(grupos, g.clave))}
                        >
                            Solo
                        </Boton>
                        <SquishSwitch
                            slot="end"
                            checked={visible}
                            ancho={44}
                            alto={26}
                            aria-label={`${visible ? 'Ocultar' : 'Mostrar'} ${g.nombre}`}
                            onIonChange={(e) => poner(g.clave, e.detail.checked)}
                        />
                    </Renglon>
                );
            })}
        </Seccion>
    ));
}

export default function FiltroCapasMenu({ evento, grupos, ocultos, onCambiar, onCerrar }) {
    const { isMobile } = useBreakpoint();
    const abierto = Boolean(evento);
    const boton = evento?.target?.closest?.('button') ?? null;
    const popRef = useRef(null);
    // Dónde lo dejó Ionic al abrir: de ahí se mide lo que hay que moverlo.
    const ancla = useRef(null);

    // Al cambiar el tamaño de la ventana el botón se mueve y Ionic no
    // recoloca un popover abierto (reportado: "no sigue al responsive"). Se
    // mueve con `--offset-x/-y`, que Ionic ya suma a su propia colocación
    // (ios.enter.js): la caja, centrada y dentro de la pantalla; la flecha,
    // frente al botón.
    useEffect(() => {
        if (!abierto || isMobile) return undefined;
        const seguir = () => {
            const a = ancla.current;
            if (!a || !boton?.isConnected) return;
            const b = boton.getBoundingClientRect();
            const centro = centroDe(b);
            popRef.current?.style.setProperty('--max-height', `${altoMax(centro)}px`);
            const alto = a.caja.offsetHeight;
            const top = Math.min(Math.max(centro - alto / 2, MARGEN), window.innerHeight - alto - MARGEN);
            const dx = `${b.left - a.x}px`;
            a.caja.style.setProperty('--offset-x', dx);
            a.caja.style.setProperty('--offset-y', `${top - a.top}px`);
            a.flecha?.style.setProperty('--offset-x', dx);
            a.flecha?.style.setProperty('--offset-y', `${centro - a.centro}px`);
        };
        window.addEventListener('resize', seguir);
        return () => window.removeEventListener('resize', seguir);
    }, [abierto, isMobile, boton]);

    // Dónde colocó Ionic la caja y la flecha al abrir, para seguir al botón
    // (efecto de arriba), y la entrada. Ionic coloca la caja al empezar su
    // animación, justo después de este evento: se mide un cuadro después.
    //
    // La entrada de Ionic es un fundido de 100 ms, que sobre el mapa se
    // sentía brusco; un rebote encima se pidió quitar ("que se vea nativo").
    // Queda la de un overlay de sistema: caja y flecha crecen juntas desde la
    // punta de la flecha, un poco desde el botón, con desaceleración y sin
    // pasarse. Con `scale`/`translate` y no `transform`: la flecha lleva un
    // `transform: rotate(90deg)` de Ionic (así apunta al botón) y escribir
    // `transform` se lo borraba.
    const alPresentar = () => {
        const raiz = popRef.current?.shadowRoot;
        const caja = raiz?.querySelector('.popover-content');
        if (!caja || !boton) return;
        const flecha = raiz.querySelector('.popover-arrow');
        for (const el of [caja, flecha]) {
            el?.style.setProperty('--offset-x', '0px');
            el?.style.setProperty('--offset-y', '0px');
        }
        requestAnimationFrame(() => {
            const b = boton.getBoundingClientRect();
            const c = caja.getBoundingClientRect();
            ancla.current = { x: b.left, centro: centroDe(b), top: c.top, caja, flecha };
            if (menosMovimiento()) return;
            const f = flecha?.getBoundingClientRect();
            const punta = { x: f ? f.right : c.right, y: f ? centroDe(f) : centroDe(b) };
            caja.style.transformOrigin = `${punta.x - c.left}px ${punta.y - c.top}px`;
            const entrada = { duration: 220, easing: 'cubic-bezier(0.2, 0, 0, 1)' };
            caja.animate([{ scale: 0.94, translate: '8px 0', opacity: 0 }, { scale: 1, translate: '0 0', opacity: 1 }], entrada);
            // La flecha, sobre su centro: moverle el origen movería el pivote
            // de su giro.
            flecha?.animate([{ translate: '8px 0', opacity: 0 }, { translate: '0 0', opacity: 1 }], entrada);
        });
    };
    const hayOcultos = grupos.some((g) => ocultos[g.clave]);
    const verTodo = (
        <Boton variante="claro" tam="sm" icono={eyeOutline} disabled={!hayOcultos} onClick={() => onCambiar({})}>
            Ver todo
        </Boton>
    );
    const filas = <Filas grupos={grupos} ocultos={ocultos} onCambiar={onCambiar} />;
    const centro = boton ? centroDe(boton.getBoundingClientRect()) : window.innerHeight / 2;

    // Los DOS montados siempre, y el ancho decide cuál está abierto: cruzar el
    // corte con el filtro abierto lo pasa de popover a hoja y de vuelta. Con
    // uno u otro montado, desmontar el abierto dejaba ninguno a la vista y el
    // botón marcado. Cerrar el que se va por ese cruce NO es cerrar el filtro.
    const movilRef = useRef(isMobile);
    useEffect(() => { movilRef.current = isMobile; }, [isMobile]);

    return (
        <>
            <IonModal
                isOpen={abierto && isMobile}
                onDidDismiss={() => { if (movilRef.current) onCerrar(); }}
                className="filtro-capas-hoja"
                breakpoints={[0, 0.5, 0.9]}
                // Abre entera (reportado: había que subirla a mano). Bajada a
                // la mitad, el mapa de arriba queda tocable y sin velo: se ve
                // el filtro aplicarse.
                initialBreakpoint={0.9}
                backdropBreakpoint={0.5}
                // Ver AvisoModal.jsx: sin esto el arrastre de la hoja pelea
                // con el desplazamiento de su contenido.
                expandToScroll={false}
            >
                <Cabecera
                    variante="hoja"
                    titulo="Qué ver"
                    inicio={verTodo}
                    fin={<Boton variante="claro" tam="sm" onClick={onCerrar}>Listo</Boton>}
                />
                <IonContent>
                    <div className="filtro-capas__cuerpo">
                        <Nota className="filtro-capas__nota">Solo cambia lo que ves en el mapa, no la parcela.</Nota>
                        {filas}
                    </div>
                </IonContent>
            </IonModal>
            <IonPopover
                ref={popRef}
                isOpen={abierto && !isMobile}
                event={evento ?? undefined}
                style={{ '--max-height': `${altoMax(centro)}px` }}
                onWillPresent={alPresentar}
                onDidDismiss={() => { if (!movilRef.current) onCerrar(); }}
                // Ionic mide `.popover-content` para centrarlo frente al botón
                // ANTES de que React monte los hijos: medía 0 de alto y la caja
                // arrancaba en el centro del botón y se salía por abajo.
                keepContentsMounted
                className="filtro-capas"
                // El popover de Ionic en su estilo iOS: el que trae la flecha
                // hacia el botón. A la izquierda de la columna de controles.
                mode="ios"
                side="left"
                alignment="center"
                arrow
            >
                <Cabecera variante="hoja" titulo="Qué ver" fin={verTodo} />
                <div className="filtro-capas__cuerpo filtro-capas__cuerpo--popover">
                    {filas}
                </div>
            </IonPopover>
        </>
    );
}
