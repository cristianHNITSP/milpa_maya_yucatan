import './MecateCard.css';
import './KpiCard.css';
import './bits/Seccion.css';
import './LoadingSkeletons.css';

// Esqueletos: imitan la forma del contenido real mientras se carga. Se
// dibujan con las MISMAS piezas que lo que va a llegar —la sección y el
// renglón del kit (bits/Seccion), la loseta de KpiCard, la tarjeta de
// MecateCard— para que al llegar los datos no se mueva nada. Antes eran
// IonList/IonItem/IonCard, con otra forma que la de las pantallas ya
// migradas (reportado: "los esqueletos siguen al estilo Ionic").

// Un hueso: un bloque con brillo que pasa. `quieto` sin brillo (un hueco
// libre, no algo que se esté cargando).
export const Hueso = ({ ancho = '100%', alto = 12, radio = 6, quieto = false, style }) => (
    <span
        className={`hueso${quieto ? ' hueso--quieto' : ''}`}
        style={{ width: ancho, height: alto, borderRadius: radio, ...style }}
        aria-hidden="true"
    />
);

// Un renglón de lista. Las piezas se PIDEN, no se adivinan: una lista sin
// selección no debe enseñar el hueco de una casilla que no va a existir.
// `lineas`: cuántas líneas de texto tendrá la fila de verdad (2 por
// omisión; una ficha de candidato trae 5). El esqueleto debe medir lo que
// va a medir el contenido, si no la pantalla salta al llegar.
export const SkeletonRow = ({
    seleccionable = false,
    icono = false,
    chip = false,
    acciones = 0,
    ancho = '55%',
    lineas = 2,
}) => (
    <div className="renglon">
        {(seleccionable || icono) && (
            <span className="renglon__inicio">
                {seleccionable && <Hueso ancho={20} alto={20} radio={5} />}
                {icono && <Hueso ancho={24} alto={24} radio={12} />}
            </span>
        )}
        <span className="renglon__cuerpo">
            <span className="esqueleto__textos">
                <Hueso ancho={ancho} alto={14} />
                <Hueso ancho="35%" alto={11} />
                {Array.from({ length: Math.max(0, lineas - 2) }).map((_, i) => (
                    <Hueso key={i} ancho={i % 2 ? '48%' : '62%'} alto={11} />
                ))}
            </span>
        </span>
        {(chip || acciones > 0) && (
            <span className="renglon__fin">
                {chip && <Hueso ancho={72} alto={22} radio={11} />}
                {Array.from({ length: acciones }).map((_, i) => <Hueso key={i} ancho={28} alto={28} radio={14} />)}
            </span>
        )}
    </div>
);

// Una sección entera con N renglones, con su título y, si la lista tendrá
// botones en la cabecera ("Todos", "Eliminados"), su hueco — sin él la
// cabecera crecía de golpe al cargar. Los renglones entran escalonados, como
// los de verdad.
export const SkeletonList = ({
    title,
    rows = 3,
    // Anchos distintos por renglón: iguales se leen como una tabla vacía.
    anchos = ['58%', '44%', '66%', '38%', '52%'],
    ...fila
}) => (
    <section className="seccion" aria-busy="true" aria-label={title ? `Cargando ${title}` : 'Cargando'}>
        <header className="seccion__titulo">
            {title}
            {(fila.seleccionable || fila.acciones) && <Hueso ancho={92} alto={24} radio={12} />}
        </header>
        <div className="lq-stagger">
            {Array.from({ length: rows }).map((_, i) => (
                <SkeletonRow key={i} ancho={anchos[i % anchos.length]} {...fila} />
            ))}
        </div>
    </section>
);

// La tarjeta de una parcela (la caja de MecateCard). `animated = false` la
// deja QUIETA: Mecates.jsx la usa para los espacios libres del cupo, donde
// no se está cargando nada.
export const SkeletonCard = ({ animated = true }) => (
    <div className="mc-tarjeta">
        <div style={{ height: 160, display: 'flex' }}>
            <Hueso alto="100%" radio={0} quieto={!animated} />
        </div>
        <div className="mc-cabecera">
            <div className="mc-cabecera__texto">
                <Hueso ancho="50%" alto={18} quieto={!animated} />
                <Hueso ancho="35%" alto={13} quieto={!animated} />
            </div>
        </div>
    </div>
);

// Una hoja de cifras (la de KpiCard/RejillaKpi), a ras del borde.
export const SkeletonKpis = ({ count = 4, tarjetas = false }) => (
    <div className={`kpi-rejilla${tarjetas ? ' kpi-rejilla--tarjetas' : ''}`} aria-busy="true" aria-label="Cargando cifras">
        {Array.from({ length: count }).map((_, i) => (
            <div className="kpi-loseta kpi-loseta--esqueleto" key={i}>
                <Hueso ancho={36} alto={36} radio={11} />
                <Hueso ancho="55%" alto={26} style={{ marginTop: 14 }} />
                <Hueso ancho="40%" alto={12} style={{ marginTop: 8 }} />
            </div>
        ))}
    </div>
);

/**
 * Esqueleto en el lenguaje de `bits/Lista` (el de Mi Resumen): la cabecera
 * de la lista (título + cuenta) y filas sueltas con su icono tintado, en vez
 * de la sección con renglones de Administración. Mismo margen que la lista
 * de verdad, así que al llegar los datos nada se mueve.
 */
export const SkeletonFilas = ({ titulo = 120, filas = 3, anchos = ['58%', '44%', '66%'], icono = true, accion = false }) => (
    <section aria-busy="true" aria-label="Cargando">
        <div className="lista-cabecera">
            <Hueso ancho={titulo} alto={13} />
            {accion && <Hueso ancho={96} alto={28} radio={14} />}
        </div>
        <div className="lista">
            <div className="lista__filas">
                {Array.from({ length: filas }).map((_, i) => (
                    <div key={i} className="fila-caja">
                        <div className="fila esqueleto__fila">
                            {icono && <Hueso ancho={38} alto={38} radio={12} />}
                            <span className="esqueleto__textos">
                                <Hueso ancho={anchos[i % anchos.length]} alto={14} />
                                <Hueso ancho="38%" alto={11} />
                            </span>
                        </div>
                    </div>
                ))}
            </div>
        </div>
    </section>
);

/** La barra de reparto de "Mis proyectos" (Mi Resumen): barra y leyenda. */
export const SkeletonReparto = () => (
    <section aria-busy="true" aria-label="Cargando mis proyectos">
        <div className="lista-cabecera"><Hueso ancho={130} alto={13} /></div>
        <div className="mr-reparto">
            <Hueso alto={12} radio={6} />
            <span style={{ display: 'flex', gap: 20 }}>
                <Hueso ancho="30%" alto={12} />
                <Hueso ancho="30%" alto={12} />
            </span>
        </div>
    </section>
);
