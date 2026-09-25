/**
 * La barra de arriba de cada pantalla y de cada hoja. Sustituye a
 * `IonToolbar` + `IonTitle` + `IonButtons` en toda la app (decidido con el
 * usuario: de Ionic queda el armazón —`IonHeader`, que es lo que la página y
 * el contenido necesitan para repartirse el alto—; lo que se ve es propio).
 *
 *     <Cabecera titulo="Avisos" fin={<Boton variante="claro">Listo</Boton>} />
 *
 * Lo que la hace distinta del toolbar de antes:
 *   · En REPOSO se funde con el fondo de la pantalla: sin franja ni sombra.
 *     La separación aparece solo cuando el contenido se desplaza por debajo
 *     —un filete en la piel iOS, elevación en Material—, que es como se
 *     comportan hoy las barras de iOS y las "top app bar" de Material 3.
 *   · `inicio` / `fin`: lo que va a cada lado (avatar, atrás, acciones).
 *   · `debajo`: una segunda fila pegada a la barra (un buscador).
 *   · `cargando`: una línea fina en su borde inferior, sin montar nada de
 *     Ionic (IonProgressBar se quedaba "pegada" al volver a una pestaña:
 *     ver el historial de AppHeader.jsx).
 *   · Título grande de iOS: si el contenido trae `.titulo-grande`, el título
 *     de la barra solo aparece cuando ese título grande pasa por debajo.
 *
 * `variante`: "pagina" (título h1) u "hoja" (modales, título h2).
 */
import { useEffect, useRef, useState } from 'react';
import { IonHeader } from '@ionic/react';
import './Cabecera.css';

export default function Cabecera({
    titulo, subtitulo, inicio, fin, debajo, cargando = false,
    variante = 'pagina', className = '', children, ...resto
}) {
    const barraRef = useRef(null);
    const [desplazado, setDesplazado] = useState(false);
    const [grandeFuera, setGrandeFuera] = useState(true);

    // El contenido HERMANO de esta cabecera (su página, su hoja o su panel)
    // es el que decide si hay algo desplazado por debajo.
    useEffect(() => {
        const barra = barraRef.current;
        const cabecera = barra?.closest('ion-header');
        const contenido = cabecera?.parentElement?.querySelector(':scope > ion-content');
        if (!contenido) return undefined;
        let caja = null;
        let raf = 0;
        let vivo = true;
        const medir = () => {
            raf = 0;
            if (!caja) return;
            setDesplazado(caja.scrollTop > 2);
            const grande = contenido.querySelector('.titulo-grande');
            if (!grande || !grande.offsetParent) { setGrandeFuera(true); return; }
            setGrandeFuera(grande.getBoundingClientRect().bottom <= barra.getBoundingClientRect().bottom + 4);
        };
        const alDesplazar = () => { if (!raf) raf = requestAnimationFrame(medir); };
        contenido.getScrollElement?.().then((el) => {
            if (!vivo || !el) return;
            caja = el;
            el.addEventListener('scroll', alDesplazar, { passive: true });
            medir();
        });
        return () => {
            vivo = false;
            cancelAnimationFrame(raf);
            caja?.removeEventListener('scroll', alDesplazar);
        };
    }, []);

    const Titulo = variante === 'hoja' ? 'h2' : 'h1';
    return (
        <IonHeader
            className={`cabecera cabecera--${variante} ${className}`.trim()}
            data-desplazado={desplazado ? '' : undefined}
            data-grande-visible={grandeFuera ? undefined : ''}
            {...resto}
        >
            <div ref={barraRef} className="cabecera__barra">
                <div className="cabecera__inicio">{inicio}</div>
                <div className="cabecera__titulo">
                    <Titulo className="cabecera__texto">{titulo}</Titulo>
                    {subtitulo && <p className="cabecera__sub">{subtitulo}</p>}
                </div>
                <div className="cabecera__fin">{fin}</div>
                {cargando && <span className="cabecera__carga" role="progressbar" aria-label="Cargando" />}
            </div>
            {debajo && <div className="cabecera__debajo">{debajo}</div>}
            {children}
        </IonHeader>
    );
}
