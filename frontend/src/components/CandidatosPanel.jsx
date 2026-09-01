import { useEffect, useState, useCallback } from 'react';
import {
    IonList, IonItem, IonLabel, IonBadge, IonButton, IonIcon, IonNote,
    useIonAlert,
} from '@ionic/react';
import {
    checkmarkCircleOutline, closeCircleOutline, locationOutline,
    linkOutline, pricetagOutline, alertCircleOutline,
} from 'ionicons/icons';
import { SkeletonList } from './LoadingSkeletons';
import ListaVacia from './ListaVacia';
import Paginador from './Paginador';
import './CandidatosPanel.css';
import CatalogoItemPanel from './CatalogoItemPanel';
import {
    listarCandidatos, descartarCandidato, aprobarCandidato, listarCatalogo,
} from '../utils/catalogoAdmin';
import { RECURSOS_CATALOGO } from '../pages/data/catalogoCampos.data';
import { avisoOk, avisoError } from '../utils/avisos';

// tipo_producto (backend, singular) → recurso (frontend, plural) — mismo
// mapeo que _RECURSOS en backend/app/catalogo/routes.py, del lado del
// cliente, porque RECURSOS_CATALOGO/catalogoAdmin.js ya hablan en plural.
const RECURSO_DE_TIPO = {
    bomba: 'bombas', panel_solar: 'paneles', controlador: 'controladores', tuberia: 'tuberias',
};

const ETIQUETA_TIPO = {
    bomba: 'Bomba', panel_solar: 'Panel solar', controlador: 'Controlador', tuberia: 'Tubería/manguera',
};

/**
 * Revisión de candidatos — lo que `descubrir_productos_candidatos`
 * (app/tasks.py) encontró buscando en la web abierta. Ver el docstring de
 * `ProductoCandidato` (backend/app/catalogo/models.py): nunca se promueve
 * solo, siempre pasa por aquí (o por el equivalente de admin real, aunque
 * ese panel es solo de consulta — ver admin_panel.py).
 *
 * Reutiliza CatalogoItemPanel (el MISMO formulario que ya usa el alta/
 * edición manual del catálogo) en dos modos:
 *   · Sin `producto_relacionado_id`: se abre como alta NUEVA, prellenada
 *     con lo que el candidato trajo — el técnico completa lo que falte
 *     (clave, alimentación...) y confirma.
 *   · Con `producto_relacionado_id`: se abre en modo EDICIÓN sobre el
 *     producto real ya existente — es "¿aplico este cambio de ficha?",
 *     no un alta.
 */
const CandidatosPanel = () => {
    const [candidatos, setCandidatos] = useState([]);
    const [meta, setMeta] = useState(null);
    const [pagina, setPagina] = useState(1);
    const [cargando, setCargando] = useState(true);
    const [enRevision, setEnRevision] = useState(null); // { candidato, item, modo, recurso }
    const [presentAlert] = useIonAlert();

    // `Promise.resolve().then(...)` antes del primer `setState`: difiere la
    // actualización a un microtask DESPUÉS de que el cuerpo del efecto ya
    // devolvió — mismo patrón que `cargarCatalogo` en AdminResumenPage.jsx,
    // para no disparar un setState sincrónico dentro del efecto.
    //
    // SIEMPRE con `pagina`: sin ese parámetro `paginar()` (backend) devuelve
    // la lista ENTERA de un tirón en vez de recortarla de diez en diez (ver
    // el docstring de backend/app/common/paginacion.py) — con cientos de
    // candidatos pendientes eso es una respuesta enorme y una lista que no
    // termina de bajar. Mismo criterio que `cargarCatalogo` en
    // AdminResumenPage.jsx: `pagina` por argumento, no leído de un cierre
    // viejo, para poder recargar la MISMA página tras aprobar/descartar.
    const cargar = useCallback((p = pagina) =>
        Promise.resolve().then(() => setCargando(true))
            .then(() => listarCandidatos({ estado: 'pendiente', pagina: p }))
            .then(({ candidatos: filas, meta: m }) => { setCandidatos(filas); setMeta(m); })
            .catch((err) => avisoError(err, 'No se pudieron cargar los candidatos.'))
            .finally(() => setCargando(false)), [pagina]);

    useEffect(() => { cargar(pagina); }, [pagina]); // eslint-disable-line react-hooks/exhaustive-deps

    const confirmarDescarte = (candidato) => presentAlert({
        header: 'Descartar candidato',
        message: `"${candidato.titulo_pagina || candidato.modelo || candidato.url}" no se va a agregar al catálogo.`,
        inputs: [{ name: 'nota', type: 'text', placeholder: 'Motivo (opcional)' }],
        buttons: [
            { text: 'Cancelar', role: 'cancel' },
            {
                text: 'Descartar',
                role: 'destructive',
                handler: async ({ nota }) => {
                    try {
                        await descartarCandidato(candidato.id, nota || '');
                        avisoOk('Candidato descartado.');
                        // Recarga la MISMA página en vez de recortar la lista
                        // en memoria: con paginado de verdad (ver `cargar`),
                        // quitar uno a mano deja `meta.total` desactualizado
                        // y, si era el último de esta página, una fila de
                        // menos en vez de traer la que sigue de la próxima.
                        cargar(pagina);
                    } catch (err) {
                        avisoError(err, 'No se pudo descartar.');
                    }
                },
            },
        ],
    });

    const abrirRevision = async (candidato) => {
        const recurso = RECURSO_DE_TIPO[candidato.tipo_producto];
        if (!recurso) return;

        if (candidato.producto_relacionado_id) {
            // El producto YA existe — se trae la lista completa y se busca
            // por id: no hay un GET de un solo producto en el backend
            // (ver app/catalogo/routes.py), y esta lista de todas formas
            // ya la pide el resto del panel de Catálogo.
            try {
                const { items } = await listarCatalogo(recurso);
                const producto = items.find((it) => it.id === candidato.producto_relacionado_id);
                if (!producto) {
                    avisoError('El producto que este candidato sugería actualizar ya no existe.');
                    return;
                }
                // `specs_detectadas` ENCIMA del producto real: es lo
                // SUGERIDO (p. ej. una ficha_tecnica_url que el producto
                // no tenía) — el técnico lo ve ya puesto en el formulario,
                // listo para confirmar o corregir, en vez de tener que
                // copiar el dato a mano desde la tarjeta del candidato.
                const item = { ...producto, ...(candidato.specs_detectadas || {}) };
                setEnRevision({ candidato, item, modo: 'actualizar_ficha', recurso });
            } catch (err) {
                avisoError(err, 'No se pudo cargar el producto relacionado.');
            }
            return;
        }

        // Alta nueva, prellenada con lo poco que el candidato ya trae.
        // Los demás campos (clave, alimentación, tipo_motor...) los
        // completa el técnico — el candidato no los conoce, y son
        // justo los que el motor de dimensionamiento necesita ciertos.
        setEnRevision({
            candidato,
            item: {
                marca: candidato.marca || '',
                modelo: candidato.modelo || candidato.titulo_pagina || '',
                precio_mxn: candidato.precio_mxn ?? '',
            },
            modo: 'nuevo',
            recurso,
        });
    };

    const guardarRevision = async (datos) => {
        const { candidato, modo, item } = enRevision;
        if (modo === 'nuevo') {
            await aprobarCandidato(candidato.id, { modo: 'nuevo', datos });
        } else {
            await aprobarCandidato(candidato.id, {
                modo: 'actualizar_ficha', productoId: item.id, campos: datos,
            });
        }
        avisoOk('Candidato aprobado.');
        // Ver el comentario en `confirmarDescarte`: recarga la página en vez
        // de recortar la lista en memoria.
        cargar(pagina);
    };

    if (cargando) return <SkeletonList title="Candidatos" rows={3} icono chip />;

    if (candidatos.length === 0) {
        // Mismo patrón que el resto de Administración (usuarios eliminados,
        // catálogo…): `ListaVacia` DENTRO de un `IonList inset`, no un `div`
        // centrado suelto — ese `div` traía solo `ion-padding` (16px) y se
        // veía diminuto junto al resto de pestañas, que sí tienen el alto y
        // el margen propios de una lista. Reportado tal cual, con captura.
        return (
            <IonList inset>
                <ListaVacia icono={checkmarkCircleOutline} className="candidatos-vacio">
                    No hay candidatos pendientes de revisión.
                </ListaVacia>
            </IonList>
        );
    }

    return (
        <>
            <IonList inset>
                {candidatos.map((c) => (
                    <IonItem key={c.id} lines="full">
                        <IonLabel className="ion-text-wrap">
                            <h2>
                                <IonBadge color="medium">{ETIQUETA_TIPO[c.tipo_producto] || c.tipo_producto}</IonBadge>
                                {' '}
                                {c.marca ? `${c.marca} — ` : ''}{c.modelo || c.titulo_pagina || 'Sin título'}
                            </h2>
                            <p>
                                <IonIcon icon={pricetagOutline} style={{ verticalAlign: 'middle' }} />{' '}
                                {c.tienda}
                                {c.precio_mxn != null && ` — $${c.precio_mxn.toLocaleString('es-MX')} MXN`}
                            </p>
                            {c.specs_detectadas?.precio_referencia_por_metro_mxn != null && (
                                <p>
                                    <IonNote color="warning">
                                        La tienda anuncia ${c.specs_detectadas.precio_referencia_por_metro_mxn.toLocaleString('es-MX')}
                                        {' '}MXN <strong>por metro</strong>, no el precio del catálogo (que es del
                                        tramo/rollo completo).
                                        {c.specs_detectadas?.precio_calculado_de_por_metro
                                            ? <> El precio de arriba (${c.precio_mxn?.toLocaleString('es-MX')} MXN) es un
                                                <strong> estimado calculado</strong> (precio/m × {c.specs_detectadas.longitud_tramo_m} m del
                                                rollo) — verifica que el rollo real sea de ese largo antes de aprobar.</>
                                            : <> No se pudo calcular el total: la página no dice de cuántos metros es el rollo,
                                                así que no se puso ningún precio en el enlace a propósito.</>}
                                    </IonNote>
                                </p>
                            )}
                            <p>
                                <IonIcon icon={locationOutline} style={{ verticalAlign: 'middle' }} />{' '}
                                {c.en_peninsula && <IonBadge color="success">Península</IonBadge>}{' '}
                                {c.envia_zona_rural && <IonBadge color="tertiary">Envía zona rural</IonBadge>}
                                {!c.en_peninsula && !c.envia_zona_rural && (
                                    <IonNote color="medium">Sin señas de envío a la región</IonNote>
                                )}
                            </p>
                            {c.producto_relacionado_id && (
                                <p>
                                    <IonIcon icon={alertCircleOutline} color="warning" style={{ verticalAlign: 'middle' }} />{' '}
                                    <IonNote color="warning">
                                        {c.consulta_busqueda === 'ficha técnica'
                                            ? `Ficha técnica sugerida para el producto #${c.producto_relacionado_id}`
                                            : `Posible actualización del producto #${c.producto_relacionado_id}`}
                                    </IonNote>
                                </p>
                            )}
                            <p>
                                <a href={c.url} target="_blank" rel="noreferrer noopener">
                                    <IonIcon icon={linkOutline} style={{ verticalAlign: 'middle' }} /> Ver página
                                </a>
                                {c.consulta_busqueda && (
                                    <IonNote color="medium"> — encontrado buscando "{c.consulta_busqueda}"</IonNote>
                                )}
                            </p>
                        </IonLabel>
                        <IonButton slot="end" fill="clear" color="danger"
                            onClick={() => confirmarDescarte(c)} aria-label="Descartar">
                            <IonIcon icon={closeCircleOutline} slot="icon-only" />
                        </IonButton>
                        <IonButton slot="end" fill="clear" color="success"
                            onClick={() => abrirRevision(c)} aria-label="Revisar y aprobar">
                            <IonIcon icon={checkmarkCircleOutline} slot="icon-only" />
                        </IonButton>
                    </IonItem>
                ))}
                <Paginador meta={meta} onPagina={setPagina} etiqueta="candidatos" />
            </IonList>

            {enRevision && (
                <CatalogoItemPanel
                    key={`candidato-${enRevision.candidato.id}`}
                    abierto
                    titulo={enRevision.modo === 'nuevo'
                        ? `Nuevo — ${RECURSOS_CATALOGO[enRevision.recurso].titulo}`
                        : `Actualizar ficha — ${RECURSOS_CATALOGO[enRevision.recurso].titulo}`}
                    campos={RECURSOS_CATALOGO[enRevision.recurso].campos}
                    item={enRevision.item}
                    recurso={enRevision.recurso}
                    onGuardar={guardarRevision}
                    onCerrar={() => setEnRevision(null)}
                />
            )}
        </>
    );
};

export default CandidatosPanel;
