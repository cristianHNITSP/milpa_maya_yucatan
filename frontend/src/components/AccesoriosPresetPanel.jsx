import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { IonIcon } from '@ionic/react';
import Boton from './bits/Boton';
import ScrubField from './bits/ScrubField';
import {
    gitCommitOutline, checkmarkCircleOutline, optionsOutline, informationCircleOutline, saveOutline, chevronDown } from 'ionicons/icons';
import { avisoOk, avisoError } from '../utils/avisos';
import { actualizarParcelaTrazada } from '../utils/parcelasGuardadas';
import { accesoriosPreset } from '../utils/accesoriosPreset';
import { GrupoRadio, OpcionRadio } from './bits/JellyRadio';
import { Seccion, SeccionTitulo, Renglon, Rotulo, Nota } from './bits/Seccion';
import LatticeLoader from './bits/LatticeLoader';

/**
 * Qué lleva la tubería del pozo a la parcela — tés, codos, válvulas.
 *
 * ── Por qué esto mueve la bomba que se propone ──────────────────────────
 *
 * Cada accesorio frena el agua un poco (su "factor K"), y esa fricción
 * entra en la CDT que la bomba tiene que vencer
 * (`backend/app/calculos/engine.py::perdidas_por_friccion`). Sin decir
 * nada, el sistema suponía un tendido casi vacío ("una Te"), que es
 * optimista: una línea bombeada real lleva casi siempre además un check
 * (para que la bomba no se descebe) y una válvula (para poder cerrarla).
 * Suponer de menos elige una bomba que se queda corta.
 *
 * ── Mismo patrón que `RiegoMedidoPanel`/`MetodoPorCultivoPanel` ─────────
 *
 * Presets en lenguaje llano ("con una vuelta", no "codo_90: 2") que
 * mantiene el técnico desde Flask-Admin — ver `AccesoriosPresetAdminView`.
 * Y "Más opciones" para quien de verdad sabe contar sus piezas, detrás de
 * un acordeón y no al frente: la mayoría no lo necesita.
 */

// Nombre corto y el que usa `AccesorioK` en BD, en el orden en que pesan
// (mayor K primero) para que lo más importante se vea primero al abrir
// "Más opciones".
const TIPOS_ACCESORIO = [
    { clave: 'valvula_globo', etiqueta: 'Válvula de globo' },
    { clave: 'filtro_malla', etiqueta: 'Filtro de malla' },
    { clave: 'check', etiqueta: 'Válvula de retención (check)' },
    { clave: 'te', etiqueta: 'Te' },
    { clave: 'codo_90', etiqueta: 'Codo de 90°' },
    { clave: 'codo_45', etiqueta: 'Codo de 45°' },
    { clave: 'reduccion', etiqueta: 'Reducción' },
    { clave: 'valvula_compuerta', etiqueta: 'Válvula de compuerta' },
];

const AccesoriosPresetPanel = forwardRef(({ parcela, onGuardado, conPie = false }, ref) => {
    const [presets, setPresets] = useState([]);
    // Nacen con lo de la parcela: vacíos, el primer render parecía un
    // cambio sin guardar (ver RiegoMedidoPanel.jsx).
    const [preset, setPreset] = useState(() => parcela?.accesorios_preset_id ?? null);
    const [manual, setManual] = useState(
        () => Boolean(parcela?.accesorios && Object.keys(parcela.accesorios).length > 0));
    // {clave: '3'} como texto, igual que el resto de los formularios de
    // este archivo: se compara como cadena y se manda como número.
    const [cantidades, setCantidades] = useState(() => Object.fromEntries(
        Object.entries(parcela?.accesorios ?? {}).map(([k, v]) => [k, String(v)])));
    const [guardando, setGuardando] = useState(false);
    // De qué parcela son los valores del formulario, y si hay algo sin
    // guardar. Refs porque solo se leen dentro del efecto de abajo: como
    // estado lo volverían a disparar.
    const idSincronizadoRef = useRef(null);
    const editandoRef = useRef(false);

    useEffect(() => { accesoriosPreset().then(setPresets).catch(() => setPresets([])); }, []);

    useEffect(() => {
        // No pisar una edición sin guardar: la parcela se refresca por
        // motivos ajenos a este panel (calcular, mover el equipo, tocar el
        // riego) y cada refresco borraba lo que se acabara de elegir aquí.
        // Mismo criterio y mismo porqué que en RiegoMedidoPanel.jsx.
        if (editandoRef.current && parcela?.id === idSincronizadoRef.current) return;
        idSincronizadoRef.current = parcela?.id;
        setPreset(parcela?.accesorios_preset_id ?? null);
        const hayManual = parcela?.accesorios && Object.keys(parcela.accesorios).length > 0;
        setManual(Boolean(hayManual));
        setCantidades(
            Object.fromEntries(
                Object.entries(parcela?.accesorios ?? {}).map(([k, v]) => [k, String(v)]),
            ),
        );
    }, [parcela?.id, parcela?.accesorios, parcela?.accesorios_preset_id]);

    const presetElegido = presets.find((p) => p.id === preset) ?? null;

    const guardar = async () => {
        setGuardando(true);
        try {
            const idNumerico = Number(String(parcela.id).split('-').pop());
            if (manual) {
                const limpio = Object.fromEntries(
                    Object.entries(cantidades)
                        .map(([k, v]) => [k, Number(v)])
                        .filter(([, v]) => Number.isFinite(v) && v > 0),
                );
                // Validado también en el servidor (tipo, tope, negativos):
                // esto solo evita el viaje a la red por algo obviamente vacío.
                await actualizarParcelaTrazada(idNumerico, {
                    accesorios: Object.keys(limpio).length ? limpio : null,
                    accesorios_preset_id: null,
                });
            } else {
                await actualizarParcelaTrazada(idNumerico, {
                    accesorios_preset_id: preset,
                    accesorios: null,
                });
            }
            avisoOk('Accesorios guardados');
            onGuardado?.();
        } catch (e) {
            avisoError(e, 'No se pudo guardar.');
        } finally {
            setGuardando(false);
        }
    };

    const comoTexto = (v) => (v == null || v === '' ? '' : String(v));
    const cantidadesGuardadas = Object.fromEntries(
        Object.entries(parcela?.accesorios ?? {}).map(([k, v]) => [k, String(v)]),
    );
    const hayCambio = manual
        ? JSON.stringify(cantidades) !== JSON.stringify(cantidadesGuardadas)
        : (preset ?? null) !== (parcela?.accesorios_preset_id ?? null);

    // Al día en cada render: `hayCambio` ya es exactamente "hay algo sin
    // guardar", que es lo que el efecto de sincronización necesita saber
    // para no pisar lo que se está editando.
    editandoRef.current = hayCambio;

    useImperativeHandle(ref, () => ({
        nombre: 'Accesorios de la tubería',
        hayQueGuardar: hayCambio,
        guardar,
    }), [hayCambio, manual, preset, cantidades]);

    return (
        <Seccion>
            <SeccionTitulo>
                <Rotulo>Accesorios de la tubería</Rotulo>
            </SeccionTitulo>

            {!manual && (
                <>
                    <Renglon lines="none">
                        <Rotulo className="ion-text-wrap">
                            <h3>¿Cómo va la tubería del pozo a la parcela?</h3>
                            <Nota>
                                Cada vuelta o válvula frena un poco el agua, y eso
                                cambia cuánta potencia necesita la bomba.
                            </Nota>
                        </Rotulo>
                    </Renglon>
                    {presets.length === 0 ? (
                        <Renglon lines="none">
                            <LatticeLoader soloGlifo cellSize={4} slot="start" />
                            <Nota>Cargando…</Nota>
                        </Renglon>
                    ) : (
                        <GrupoRadio
                            // El dato GUARDADO, no la selección en curso.
                            // Con el estado local la key cambiaba en cada
                            // clic, React desmontaba y volvía a montar el
                            // grupo, y la opción recién marcada aparecía en
                            // blanco: parecía que el guardado había fallado.
                            // Mismo fallo que tenían los dos grupos de
                            // RiegoMedidoPanel.jsx.
                            key={`accesorios-${presets.length}-${parcela?.accesorios_preset_id ?? 'sin'}`}
                            value={preset}
                            onIonChange={(e) => setPreset(e.detail.value)}
                        >
                            {presets.map((p) => (
                                <Renglon key={p.id}>
                                    <OpcionRadio value={p.id}>
                                        <Rotulo className="ion-text-wrap">
                                            <h3>{p.nombre}</h3>
                                            <Nota>{p.como_se_reconoce}</Nota>
                                        </Rotulo>
                                    </OpcionRadio>
                                </Renglon>
                            ))}
                        </GrupoRadio>
                    )}

                    {presetElegido ? (
                        <Renglon lines="none">
                            <IonIcon slot="start" icon={checkmarkCircleOutline} color="success" />
                            <Rotulo className="ion-text-wrap">
                                {/* Antes esto solo decía "es una estimación",
                                    sin decir DE QUÉ — para ver las piezas
                                    reales había que adivinar que "Más
                                    opciones" (pensado para contar las TUYAS)
                                    también mostraba las del preset si lo
                                    abrías. Reportado tal cual: "no se
                                    entiende, hace falta anexar más feedback
                                    [...] decir qué valores serán [los que
                                    se usan]". */}
                                <p>
                                    <Nota>
                                        {Object.entries(presetElegido.accesorios ?? {})
                                            .filter(([, cantidad]) => cantidad > 0)
                                            .map(([clave, cantidad]) => (
                                                `${cantidad} ${(TIPOS_ACCESORIO
                                                    .find((t) => t.clave === clave)?.etiqueta
                                                    ?? clave).toLowerCase()}`
                                            ))
                                            .join(', ')}
                                    </Nota>
                                </p>
                                <p>
                                    <Nota>
                                        Es una estimación de instalación típica, no una
                                        medida. Si conoces tu tendido exacto, ábrelo abajo.
                                    </Nota>
                                </p>
                            </Rotulo>
                        </Renglon>
                    ) : (
                        // Sin nada elegido no se calcula (ver
                        // `datosFaltantes`, clave 'accesorios'): antes caía
                        // a un supuesto fijo de una Te y dejaba calcular.
                        <Renglon lines="none">
                            <IonIcon slot="start" icon={informationCircleOutline} color="medium" />
                            <Rotulo className="ion-text-wrap">
                                <Nota>
                                    Elige el que más se parezca a tu caso y
                                    guárdalo: sin esto no se puede calcular la
                                    bomba.
                                </Nota>
                            </Rotulo>
                        </Renglon>
                    )}
                </>
            )}

            {/* Un <details> nativo en vez de IonAccordion (mismo
                plegable que "Cómo se calculó", MecateDetalleModal.css). */}
            <details
                className="plegable"
                open={manual}
                onToggle={(e) => setManual(e.currentTarget.open)}
            >
                <summary className="renglon renglon--sin-linea plegable__cabecera">
                    <span className="renglon__inicio">
                        <IonIcon icon={optionsOutline} color="medium" />
                    </span>
                    <span className="renglon__cuerpo">
                        <Rotulo>Más opciones: contar mis propios accesorios</Rotulo>
                    </span>
                    <IonIcon className="plegable__flecha" icon={chevronDown} aria-hidden="true" />
                </summary>
                {TIPOS_ACCESORIO.map((t) => (
                    <Renglon key={t.clave}>
                        <IonIcon slot="start" icon={gitCommitOutline} color="medium" />
                        {/* ScrubField (bits/): arrastrar o escribir. */}
                        <ScrubField
                            min={0} max={50} step={1} unidad=" piezas"
                            label={t.etiqueta}
                            value={comoTexto(cantidades[t.clave])}
                            onIonInput={(e) => setCantidades((prev) => ({
                                ...prev, [t.clave]: e.detail.value,
                            }))}
                        />
                    </Renglon>
                ))}
            </details>

            {!conPie && (
                <Renglon lines="none">
                    <Boton
                        slot="end" tam="sm" icono={saveOutline}
                        cargando={guardando}
                        disabled={!manual && preset == null}
                        onClick={guardar}
                    >
                        Guardar
                    </Boton>
                </Renglon>
            )}
        </Seccion>
    );
});

AccesoriosPresetPanel.displayName = 'AccesoriosPresetPanel';

export default AccesoriosPresetPanel;
