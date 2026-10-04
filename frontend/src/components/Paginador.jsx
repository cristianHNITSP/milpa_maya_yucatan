import Boton from './bits/Boton';
import Counter from './bits/Counter';
import { chevronBackOutline, chevronForwardOutline } from 'ionicons/icons';
import { barraArriba } from '../utils/anclaScroll';
import './Paginador.css';

/**
 * Paginador de listas, uno solo para toda la app.
 *
 * Todas las listas —usuarios, catálogo, parcelas, proyectos, documentos—
 * pasan de diez en diez. El mismo número en todas para que moverse entre
 * pantallas no obligue a reaprender cuánto cabe en una.
 *
 * `meta` es lo que devuelve el backend (backend/app/common/paginacion.py):
 * `{ total, pagina, paginas, por_pagina, paginado }`. Se le pasa tal cual
 * en vez de desarmarlo en cinco props, porque llega así de la respuesta y
 * partirlo solo daría más sitios donde equivocarse.
 *
 * No se dibuja con una sola página: un paginador con un único botón
 * desactivado es ruido. Pero el CONTEO sí se enseña siempre que haya algo,
 * porque "26 bombas" es información aunque quepan en una pantalla.
 */
// `conteo`: el texto del conteo, cuando lo que se pagina NO es todo del
// mismo tipo — en Mis Parcelas se paginan las parcelas MÁS los huecos del
// cupo, y "1 a 3 de 7 parcelas" con una sola parcela era falso.
const Paginador = ({ meta, onPagina, etiqueta = 'elementos', className = '', conteo = null }) => {
    if (!meta || !meta.total) return null;

    const { total, pagina = 1, paginas = 1 } = meta;
    const unaSola = paginas <= 1;
    // Otra página se lee desde arriba: la vista SUBE —suave— hasta el inicio
    // de su sección en vez de quedarse abajo o teletransportarse al cambiar
    // de tamaño la lista (reportado). Mismo mecanismo que las pestañas
    // (utils/anclaScroll.js::barraArriba): si el inicio ya se ve, no se mueve.
    const ir = (e, p) => {
        const seccion = e.currentTarget.closest('.seccion') ?? e.currentTarget.closest('.paginador');
        barraArriba(seccion);
        onPagina(p);
    };

    return (
        <div className={`paginador${unaSola ? ' paginador--solo-conteo' : ''}${className ? ` ${className}` : ''}`}>
            <span className="paginador__conteo">
                {conteo ?? (unaSola
                    ? `${total} ${etiqueta}`
                    /* Qué se está viendo del total, no solo el número de
                       página: "11 a 20 de 26" dice cuánto falta; "página 2
                       de 3" obliga a multiplicar. */
                    : `${(pagina - 1) * meta.por_pagina + 1} a ` +
                      `${Math.min(pagina * meta.por_pagina, total)} de ${total} ${etiqueta}`)}
            </span>

            {!unaSola && (
                <div className="paginador__botones">
                    <Boton
                        variante="claro"
                        tam="sm"
                        icono={chevronBackOutline}
                        disabled={pagina <= 1}
                        onClick={(e) => ir(e, pagina - 1)}
                        aria-label="Página anterior"
                    />
                    {/* La página rueda (bits/Counter) al pasar. */}
                    <span className="paginador__pagina mono" aria-live="polite">
                        <Counter value={pagina} /> / {paginas}
                    </span>
                    <Boton
                        variante="claro"
                        tam="sm"
                        icono={chevronForwardOutline}
                        disabled={pagina >= paginas}
                        onClick={(e) => ir(e, pagina + 1)}
                        aria-label="Página siguiente"
                    />
                </div>
            )}
        </div>
    );
};

export default Paginador;
