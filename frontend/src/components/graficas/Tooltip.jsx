/**
 * La burbuja. El VALOR manda y el nombre lo acompaña: es al revés que en la
 * leyenda, porque aquí quien mira ya sabe qué serie señaló y lo que busca es
 * el número.
 *
 * La identidad la lleva un trazo del color de la serie, no el texto: un tono
 * claro como texto sobre la superficie no se lee, y el sistema de diseño lo
 * dice igual (§1.2, el color vive en el chip, no en la tipografía).
 */
export function Tooltip({ lectura }) {
    if (!lectura) return null;
    // `left`/`top` con transform prohibido (§1.4): la burbuja se ancla con
    // márgenes negativos calculados en CSS, no desplazándola.
    return (
        <div
            className={`grafica-tooltip${lectura.filas ? ' grafica-tooltip--multi' : ''}${lectura.abajo ? ' grafica-tooltip--abajo' : ''}`}
            style={{ left: `${lectura.x}px`, top: `${lectura.y}px` }}
            role="status"
            aria-live="polite"
        >
            {/* ── Varias series a la vez ──────────────────────────────────────
                En una gráfica de líneas la lectura NO es de un punto sino de
                una posición del eje: quien mira señala un mes y quiere las dos
                cifras de ese mes. Obligar a acertar sobre una línea concreta
                para ver su valor es pedir puntería para leer un dato, y con dos
                series casi pegadas al eje es imposible. Por eso aquí manda el
                mes y debajo van todas las series. */}
            {lectura.filas ? (
                <>
                    <span className="grafica-tooltip__eje">{lectura.serie}</span>
                    {lectura.filas.map((f) => (
                        <span key={f.serie} className="grafica-tooltip__fila">
                            <span className="grafica-tooltip__clave" style={{ background: f.color }} />
                            {/* Texto, no HTML: los nombres vienen de fuera. */}
                            <span className="grafica-tooltip__nombre">{f.serie}</span>
                            <span className="grafica-tooltip__cifra">{f.valor}</span>
                        </span>
                    ))}
                </>
            ) : (
                <>
                    <span className="grafica-tooltip__valor">{lectura.valor}</span>
                    <span className="grafica-tooltip__serie">
                        {lectura.color && (
                            <span className="grafica-tooltip__clave" style={{ background: lectura.color }} />
                        )}
                        {/* Texto, no HTML: los nombres vienen del backend y de
                            la base, o sea de fuera. `innerHTML` sería una
                            inyección. */}
                        {lectura.serie}
                    </span>
                    {lectura.detalle && <span className="grafica-tooltip__detalle">{lectura.detalle}</span>}
                </>
            )}
        </div>
    );
}
