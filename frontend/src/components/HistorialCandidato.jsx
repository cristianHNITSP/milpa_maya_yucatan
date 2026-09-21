import { useEffect, useState } from 'react';
import { IonNote } from '@ionic/react';
import { historialCandidato } from '../utils/catalogoAdmin';
import { avisoError } from '../utils/avisos';
import Paginador from './Paginador';
import './EnlacesProducto.css';
import LatticeLoader from './bits/LatticeLoader';

// Palabras llanas para cada `tipo` de CandidatoEvento (backend/app/catalogo/
// models.py) — nadie tiene que saber qué significa 'specs_actualizadas'.
const ETIQUETA_EVENTO = {
    enlace_muerto: 'Enlace dejó de responder',
    enlace_recuperado: 'Enlace volvió a responder',
    descuento_detectado: 'Descuento detectado',
    fuente_agregada: 'Nueva tienda encontrada',
    reingresado: 'Reencontrado tras descartarse',
    specs_actualizadas: 'Editado a mano',
};

/**
 * Historial de actualizaciones de UN candidato — cuándo el bot (o una
 * persona) le cambió algo, con fecha. Reportado tal cual: "no veo ninguna
 * actualización o una etiqueta que diga producto actualizado con fecha
 * [...] estaría cool tenerlos y organizarlo, nuevamente paginado de 10 en
 * 10". Mismo espíritu que el historial de precios por tienda de
 * `EnlacesCandidato.jsx`, pero a nivel del candidato entero, y paginado
 * en el SERVIDOR porque este historial no tiene tope de tamaño (crece
 * mientras el candidato siga pendiente).
 */
const HistorialCandidato = ({ candidatoId }) => {
    const [pagina, setPagina] = useState(1);
    const [eventos, setEventos] = useState(null);
    const [meta, setMeta] = useState(null);

    useEffect(() => {
        let vivo = true;
        // Sin bandera de "cargando" aparte: `eventos === null` ya distingue
        // "todavía no llegó nada" (primer render) de "llegó una lista, aunque
        // esté vacía" — un flash de spinner en cada cambio de página sería
        // más ruido que la brevedad de la espera lo justifica.
        historialCandidato(candidatoId, pagina)
            .then(({ eventos: e, meta: m }) => { if (vivo) { setEventos(e); setMeta(m); } })
            .catch((err) => { if (vivo) avisoError(err, 'No se pudo cargar el historial.'); });
        return () => { vivo = false; };
    }, [candidatoId, pagina]);

    return (
        <div className="enlaces">
            <div className="enlaces__cabecera">
                <span className="enlaces__titulo">Historial</span>
            </div>

            {eventos === null ? (
                <LatticeLoader soloGlifo cellSize={4} label="Cargando historial" />
            ) : eventos.length === 0 ? (
                <IonNote className="enlaces__vacio">
                    Sin eventos todavía. La verificación semanal y cualquier edición quedarán aquí.
                </IonNote>
            ) : (
                <>
                    <div className="enlaces__panel">
                        {eventos.map((e) => (
                            <div key={e.id} className="enlaces__fila-historial">
                                <span className="enlaces__hist-fecha">
                                    {e.creado_en
                                        ? new Date(e.creado_en).toLocaleDateString('es-MX', {
                                            day: '2-digit', month: 'short', year: '2-digit',
                                        })
                                        : '·'}
                                </span>
                                <span className="enlaces__hist-tienda">
                                    {ETIQUETA_EVENTO[e.tipo] || e.tipo}
                                </span>
                                <IonNote className="enlaces__hist-origen">{e.detalle}</IonNote>
                            </div>
                        ))}
                    </div>
                    <Paginador meta={meta} onPagina={setPagina} etiqueta="eventos" />
                </>
            )}
        </div>
    );
};

export default HistorialCandidato;
