import { IonGrid, IonRow, IonCol } from '@ionic/react';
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
    // Columnas nativas de Ionic (§8 del sistema de diseño): 1 en móvil,
    // 2 en tablet, 3 en desktop/tablet horizontal. `.lq-stagger` va en el
    // IonRow (no en el IonGrid) para que anime cada IonCol individual, no
    // el row completo de un tirón.
    <IonGrid className="mecates-grid">
        <IonRow className="lq-stagger">
            {parcelas.map((p, i) => (
                <IonCol key={p?.id ?? `hueco-${i}`} size="12" sizeMd="6" sizeLg="4">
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
                </IonCol>
            ))}
        </IonRow>
    </IonGrid>
);

export default Mecates;
