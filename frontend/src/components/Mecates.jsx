import MecateCard from './MecateCard';
import { SkeletonCard } from './LoadingSkeletons';
import './Mecates.css';

// Lista de parcelas. Entra escalonada (lq-stagger: cada card se enfoca con un
// pequeño retardo, sin translate — §11).
//
// `parcelas` puede traer huecos: MiParcelasPage la rellena con `null` hasta
// el límite del piloto (ver data/limites.js) para que el paginador enseñe
// SIEMPRE la capacidad completa, no solo lo que ya existe — así se ve cuánto
// espacio queda sin necesidad de un cartel aparte. Un hueco se dibuja con el
// MISMO `SkeletonCard` del resto de la app, pero quieto (`animated={false}`):
// no está cargando nada, es sitio libre.
const Mecates = ({
    parcelas = [],
    // Selección masiva (ver MiParcelasPage.jsx): con `seleccionActiva` cada
    // tarjeta enseña su casilla. Pasan de largo hasta MecateCard, que es
    // quien de verdad la dibuja.
    seleccionActiva = false, estaSeleccionada, onAlternarSeleccion,
    idAAbrir = null,
    onDetalleCerrado,
}) => (
    // Tantas columnas como quepan (Mecates.css, rejilla intrínseca).
    // `.lq-stagger` escalona la entrada de cada tarjeta.
    <div className="mecates-grid lq-stagger">
            {parcelas.map((p, i) => (
                <div key={p?.id ?? `hueco-${i}`} className="mecates-grid__celda">
                    {p ? (
                        <MecateCard
                            parcela={p}
                            // Abierta de entrada si se pidió esta. Ver
                            // MiParcelasPage: la petición vive en la página
                            // porque la lista se recarga y remonta esto.
                            abrirDetalle={idAAbrir != null
                                && String(p.id).split('-').pop() === String(idAAbrir)}
                            onDetalleCerrado={onDetalleCerrado}
                            seleccionActiva={seleccionActiva}
                            seleccionada={estaSeleccionada?.(p.id) ?? false}
                            onAlternarSeleccion={() => onAlternarSeleccion?.(p.id)}
                        />
                    ) : (
                        <div className="mecates-hueco">
                            <SkeletonCard animated={false} />
                            <span className="mecates-hueco__texto">Espacio disponible</span>
                        </div>
                    )}
                </div>
            ))}
    </div>
);

export default Mecates;
