import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { IonIcon } from '@ionic/react';
import Boton from './bits/Boton';
import ScrubField from './bits/ScrubField';
import {
    waterOutline, resizeOutline, informationCircleOutline, createOutline,
    checkmarkCircleOutline, saveOutline } from 'ionicons/icons';
import { avisoOk, avisoError } from '../utils/avisos';
import { actualizarParcelaTrazada } from '../utils/parcelasGuardadas';
import { texturasSuelo } from '../utils/texturasSuelo';
import { useSitioParcela } from '../utils/sitioParcela';
import { separacionesPreset } from '../utils/separacionesPreset';
import { cultivoPorId } from '../utils/cultivos';
import AjusteAsentado from './AjusteAsentado';
import { GrupoRadio, OpcionRadio } from './bits/JellyRadio';
import { Seccion, SeccionTitulo, Renglon, Rotulo, Nota } from './bits/Seccion';
import LatticeLoader from './bits/LatticeLoader';

/**
 * Cuánta superficie moja el goteo — SIN pedir que se mida lo que no existe.
 *
 * ── El error que esto corrige ───────────────────────────────────────────
 *
 * La primera versión pedía dos números con cinta métrica: la separación
 * entre cintas y el ancho de la banda húmeda. Y estaba mal de raíz, porque
 * los dos son propiedades del SISTEMA DE GOTEO QUE SE VA A INSTALAR, no del
 * terreno que el agricultor ya tiene. A quien todavía no tiene riego se le
 * estaba pidiendo que midiera algo que no existe.
 *
 * El síntoma era exactamente ese: dos campos vacíos que decían "sin medir",
 * un aviso diciendo que medirlos bajaría la propuesta a la mitad, y ninguna
 * forma de hacerlo. Y mientras tanto el cálculo suponía que se riega la
 * superficie entera, que es el supuesto más caro de todos.
 *
 * ── Lo que se hace en su lugar ──────────────────────────────────────────
 *
 * Las dos cifras se PROPONEN de cosas que sí se saben:
 *
 *   · La separación sale del marco de siembra del cultivo — una cinta por
 *     hilera, y la hilera la fija el cultivo (`separacion_cintas_sugerida_m`).
 *   · El ancho de la banda sale de cómo el suelo reparte el agua: estrecha
 *     en arenoso, ancha en arcilloso. El agricultor no sabe decir
 *     "franco-arcilloso", pero sí sabe si su tierra encharca o se le va el
 *     agua — y esa es la pregunta que se le hace.
 *
 * Quien YA tiene riego instalado puede medir y su número manda siempre. Los
 * campos siguen ahí, detrás de "Ya tengo el riego puesto", en vez de ser lo
 * primero que se pide.
 */
function fraccionMojada(separacion, ancho) {
    const s = Number(separacion);
    const a = Number(ancho);
    if (!(s > 0) || !(a > 0)) return null;
    return Math.min(Math.max(a / s, 0.2), 1);
}

// `forwardRef` para que el pie del modal pueda guardar este panel sin que el
// panel tenga que empujar su estado hacia arriba en cada tecla. Ver
// `useImperativeHandle` más abajo y el pie en MecateDetalleModal.
const RiegoMedidoPanel = forwardRef(({
    parcela, onGuardado, asentado = false,
    // Se avisa hacia arriba de lo que hay ELEGIDO pero sin guardar. Sin
    // esto, la lista de "Antes de calcular" seguía diciendo "falta decir
    // cómo es tu tierra" con el suelo ya marcado en pantalla, porque esa
    // lista mira la parcela GUARDADA y no ve lo que se acaba de tocar.
    // Reportado: "ya puse el tipo de suelo y ese aviso sigue diciendo que
    // hace falta; persiste hasta que doy a guardar".
    onSeleccionSinGuardar,
    // Con pie, el panel no dibuja su propio botón: dos botones de guardar en
    // la misma pantalla es preguntarle al usuario cuál de los dos vale.
    conPie = false,
    // ¿El modal que contiene este panel está abierto? Hace falta porque el
    // detalle NO se desmonta al cerrarse (`keepContentsMounted`), así que
    // sin esto el candado abierto a mano sobrevivía a cerrar y reabrir
    // —incluso a abrir otra parcela— para siempre. Ver el efecto de más
    // abajo.
    modalAbierto = true,
}, ref) => {
    // Abierto a la fuerza: el ajuste está asentado pero el usuario ha pedido
    // cambiarlo y lo ha confirmado. Ver components/AjusteAsentado.jsx.
    const [abierto, setAbierto] = useState(false);
    // Todo nace YA con lo de la parcela (no vacío hasta el efecto de abajo):
    // un primer render con el formulario vacío contra lo guardado se leía
    // como "cambios sin guardar", y el detalle decía "Guarda los ajustes
    // primero" o "Elegiste «Intermedio», falta guardarlo" sin haber tocado
    // nada (reportado al abrir desde el mapa grande).
    const [separacion, setSeparacion] = useState(() => parcela?.separacion_cintas_m ?? '');
    const [ancho, setAncho] = useState(() => parcela?.ancho_mojado_m ?? '');
    const [textura, setTextura] = useState(() => parcela?.textura_suelo_id ?? null);
    const [texturas, setTexturas] = useState([]);
    const [separacionPreset, setSeparacionPreset] = useState(() => parcela?.separacion_preset_id ?? null);
    const [separacionesDisponibles, setSeparacionesDisponibles] = useState([]);
    const [midiendo, setMidiendo] = useState(
        () => parcela?.separacion_cintas_m != null || parcela?.ancho_mojado_m != null);
    const [guardando, setGuardando] = useState(false);
    // ── Lo que de verdad está guardado, según este panel ────────────────
    //
    // `hayCambio` se comparaba contra la PARCELA que llega por prop, y esa
    // no se refresca mientras el modal está abierto: al guardar, el panel
    // seguía viendo el valor viejo, `hayQueGuardar` se quedaba en cierto y
    // el pie del modal dejaba «Calcular» apagado hasta cerrar y volver a
    // entrar. Reportado tal cual: "ya guardé todo y no me deja calcular;
    // salí y volví a entrar y ya me deja".
    //
    // El panel SABE lo que acaba de escribir, así que lleva su propia
    // referencia y no depende de que la prop se ponga al día. Nace de la
    // parcela y se actualiza al guardar.
    const [guardado, setGuardado] = useState(() => ({
        textura: parcela?.textura_suelo_id ?? null,
        preset: parcela?.separacion_preset_id ?? null,
        separacion: parcela?.separacion_cintas_m ?? '',
        ancho: parcela?.ancho_mojado_m ?? '',
    }));
    // De qué parcela son los valores que hay ahora en el formulario. Cambiar
    // de parcela SIEMPRE resincroniza, aunque hubiera algo a medio editar:
    // conservar lo tecleado para otro terreno sería peor que perderlo.
    const idSincronizadoRef = useRef(null);

    useEffect(() => { texturasSuelo().then(setTexturas).catch(() => setTexturas([])); }, []);
    // Lo que el mapa de suelos estima bajo esta parcela (aproximado, ~250 m):
    // se ofrece como sugerencia, nunca se aplica solo.
    const estimado = useSitioParcela(parcela).suelo;
    const texturaEstimada = estimado?.textura ? texturas.find((t) => t.clave === estimado.textura) : null;
    // «Automático» = no elegir: se usa la tierra que estima el mapa de suelos.
    // Sin dato del mapa, no hay automático y no elegir sigue siendo «sin elegir».
    const AUTO = 'auto';
    // Este panel pregunta por la separación ENTRE CINTAS. El otro eje —de
    // gotero a gotero— se pide en el paso 3 del alta, y pedir la lista sin
    // filtrar mezclaría aquí valores diez veces más chicos.
    useEffect(() => { separacionesPreset('entre_cintas').then(setSeparacionesDisponibles).catch(() => setSeparacionesDisponibles([])); }, []);

    // Lo que el usuario está editando AHORA, para no pisárselo. Un ref y no
    // estado: solo hace falta leerlo dentro del efecto de abajo, y guardarlo
    // como estado lo volvería a disparar.
    const editandoRef = useRef(false);

    useEffect(() => {
        // ── No pisar una edición sin guardar ────────────────────────────
        //
        // Este efecto vuelve a poner en los campos lo que dice la parcela, y
        // se dispara cada vez que ese objeto cambia. El problema es que la
        // parcela se refresca por motivos que NO tienen que ver con este
        // panel: guardar el estado al calcular, mover el equipo, tocar el
        // riego por cultivo... todos recargan la lista de parcelas.
        //
        // Cuando eso pasaba con un suelo elegido y todavía sin guardar, la
        // selección se borraba sola y parecía que el guardado había fallado
        // —reportado tal cual, y de lo que más molesta porque el dato sí se
        // había elegido—. Con la edición en curso se deja el formulario en
        // paz; en cuanto se guarda, `hayCambio` es falso y este efecto
        // vuelve a mandar, que es lo que hace falta para reflejar lo
        // guardado y para cambiar de parcela.
        if (editandoRef.current && parcela?.id === idSincronizadoRef.current) return;
        idSincronizadoRef.current = parcela?.id;
        setSeparacion(parcela?.separacion_cintas_m ?? '');
        setAncho(parcela?.ancho_mojado_m ?? '');
        setTextura(parcela?.textura_suelo_id ?? null);
        setSeparacionPreset(parcela?.separacion_preset_id ?? null);
        setGuardado({
            textura: parcela?.textura_suelo_id ?? null,
            preset: parcela?.separacion_preset_id ?? null,
            separacion: parcela?.separacion_cintas_m ?? '',
            ancho: parcela?.ancho_mojado_m ?? '',
        });
        // Si ya midió, se entra en modo medida: es su dato y manda.
        setMidiendo(parcela?.separacion_cintas_m != null
            || parcela?.ancho_mojado_m != null);
    }, [parcela?.id, parcela?.separacion_cintas_m, parcela?.ancho_mojado_m,
        parcela?.textura_suelo_id, parcela?.separacion_preset_id]);

    // Solo aplica al goteo: en aspersión no hay bandas, se moja todo.
    // El corte por método NO va aquí: salir antes de los hooks los deja de
    // llamar en ese render y React exige que sean siempre los mismos y en el
    // mismo orden. Estaba así, y al añadir `useImperativeHandle` el linter lo
    // cazó. La comprobación se hace al final, justo antes de pintar.
    //
    // Y mira el REPARTO, no solo el método de la parcela. Ese campo se
    // rellena únicamente cuando se riega todo igual —el atajo—; lo normal es
    // decidir cultivo por cultivo, y entonces queda vacío. El panel se
    // escondía entero: al dimensionar ya no se preguntaba el tipo de suelo,
    // aunque hubiera goteo de por medio, y la fracción mojada salía de una
    // estimación por defecto sin que nadie lo dijera. Basta con que UN
    // cultivo vaya por goteo para que la pregunta tenga sentido — es la misma
    // lectura que ya hace `avisosDelReparto` en MecateDetalleModal.
    // Del reparto y solo del reparto: `parcela.metodo_riego` ya no existe
    // (una parcela es geometría y no siembra nada). Basta con que UN
    // cultivo vaya por goteo para que la pregunta del ancho mojado tenga
    // sentido.
    const esGoteo = (parcela?.reparto ?? []).some(
        (c) => (c.metodo_riego ?? '').toLowerCase().includes('goteo'));

    // La separación que propone el cultivo dominante. Sale del catálogo, no
    // de aquí: el marco de siembra es dato agronómico.
    const dominante = cultivoPorId(parcela?.reparto?.[0]?.cultivo_id
        ?? parcela?.cultivo_id);
    const sepSugerida = dominante?.separacion_cintas_sugerida_m ?? null;
    // La tierra con la que se calcula: la elegida o, en automático, la del mapa.
    const texturaActivaId = textura ?? texturaEstimada?.id ?? null;
    const anchoSugerido = texturas.find((t) => t.id === texturaActivaId)?.ancho_mojado_m ?? null;
    // Sin cultivo que sugiera una separación, el preset elegido es lo que
    // hay — mismo respaldo que ya usa `textura` para el ancho mojado.
    const sepPresetM = separacionesDisponibles.find((s) => s.id === separacionPreset)?.separacion_m ?? null;
    // La misma regla que el cálculo (backend: `separacion_con_origen`): lo
    // elegido manda; si no, lo que pide la TIERRA (en arenosa, más juntas;
    // `separacion_cintas_m` de la textura), sin pasar de las hileras del
    // cultivo.
    const sepTierra = texturas.find((t) => t.id === texturaActivaId)?.separacion_cintas_m ?? null;
    const porTierraYCultivo = [sepTierra, sepSugerida].filter((x) => x != null).map(Number);
    const sepEstimada = sepPresetM ?? (porTierraYCultivo.length ? Math.min(...porTierraYCultivo) : null);
    const laTierraManda = sepPresetM == null && sepTierra != null && (sepSugerida == null || Number(sepTierra) < Number(sepSugerida));

    const fwMedida = fraccionMojada(separacion, ancho);
    const fwEstimada = fraccionMojada(sepEstimada, anchoSugerido);
    const fw = midiendo ? fwMedida : fwEstimada;

    const guardar = async () => {
        setGuardando(true);
        try {
            const idNumerico = Number(String(parcela.id).split('-').pop());
            await actualizarParcelaTrazada(idNumerico, midiendo
                ? {
                    // Vaciar un campo es borrar la medida, no mandar cero.
                    separacion_cintas_m: separacion === '' ? null : Number(separacion),
                    ancho_mojado_m: ancho === '' ? null : Number(ancho),
                }
                : {
                    // Volver a la estimación: se limpian las medidas para que
                    // no queden mandando por detrás de una pantalla que ya no
                    // las enseña.
                    textura_suelo_id: textura,
                    separacion_preset_id: separacionPreset,
                    separacion_cintas_m: null,
                    ancho_mojado_m: null,
                });
            // La referencia se mueve AQUÍ, con lo que se acaba de escribir:
            // así `hayCambio` cae a falso en el acto y el pie del modal
            // habilita «Calcular» sin esperar a que la prop se refresque.
            setGuardado(midiendo
                ? { ...guardado,
                    separacion: separacion === '' ? null : Number(separacion),
                    ancho: ancho === '' ? null : Number(ancho) }
                : { textura, preset: separacionPreset, separacion: '', ancho: '' });
            avisoOk(midiendo ? 'Medidas guardadas' : 'Suelo guardado');
            onGuardado?.();
        } catch (e) {
            avisoError(e, 'No se pudo guardar.');
        } finally {
            setGuardando(false);
        }
    };

    // Lo que hay ahora frente a lo que está guardado. Los campos numéricos
    // se comparan como texto porque el formulario los tiene como cadena y la
    // parcela como número: 0.8 y "0.8" son el mismo dato.
    const comoTexto = (v) => (v == null || v === '' ? '' : String(v));
    // Contra `guardado` y no contra la prop: ver el porqué donde se declara.
    const hayCambio = midiendo
        ? (comoTexto(separacion) !== comoTexto(guardado.separacion)
            || comoTexto(ancho) !== comoTexto(guardado.ancho))
        : (textura ?? null) !== (guardado.textura ?? null)
            || (separacionPreset ?? null) !== (guardado.preset ?? null);

    // Al día en cada render: `hayCambio` ya compara el formulario contra la
    // parcela, así que es exactamente "hay algo sin guardar".
    editandoRef.current = hayCambio;

    // ── El candado se vuelve a cerrar SOLO ──────────────────────────────
    //
    // `abierto` es la excepción: el ajuste está asentado pero el usuario
    // pidió cambiarlo y lo confirmó (ver components/AjusteAsentado.jsx).
    // Se ponía a `true` y NUNCA volvía a `false`, y eso convertía una
    // guarda en un pestillo de un solo uso:
    //
    //   · tras guardar y volver a calcular, el ajuste quedaba otra vez
    //     dentro de una propuesta vigente y seguía editable;
    //   · el detalle se monta con `keepContentsMounted` y no se desmonta
    //     nunca tras la primera apertura (MecateCard.jsx), así que cerrar
    //     y reabrir —o abrir OTRA parcela desde la misma tarjeta— tampoco
    //     lo cerraba.
    //
    // Reportado señalando esta lista: "aquí no debe poder cambiar
    // absolutamente nada". Con una propuesta vigente en pantalla, no debe.
    //
    // Se cierra cuando vuelve a haber algo que proteger (`asentado` pasa a
    // cierto: se acaba de calcular o de guardar) y cuando el modal se
    // cierra o cambia de parcela.
    useEffect(() => {
        if (asentado || !modalAbierto) setAbierto(false);
    }, [asentado, modalAbierto, parcela?.id]);

    const bloqueado = asentado && !abierto;

    // Hacia arriba, en un efecto (avisar al padre durante el render dispara
    // el aviso de React por actualizar otro componente mientras este pinta).
    // Se manda el NOMBRE, no el id: quien lo enseña no tiene el catálogo.
    const sueloElegido = textura == null && texturaEstimada
        ? `${texturaEstimada.nombre} (automático)`
        : (texturas.find((x) => x.id === textura)?.nombre ?? null);
    useEffect(() => {
        onSeleccionSinGuardar?.({
            textura: hayCambio && !midiendo ? sueloElegido : null,
            hayCambio: hayCambio && !bloqueado,
        });
    }, [onSeleccionSinGuardar, sueloElegido, hayCambio, midiendo, bloqueado]);

    // Lo que el pie del modal puede pedirle a este panel.
    //
    // Va por referencia y no empujando el estado hacia arriba en cada tecla:
    // el pie solo necesita saber si hay algo que guardar y poder pedirlo, no
    // seguir el valor de cada campo.
    useImperativeHandle(ref, () => ({
        nombre: 'Cómo moja el goteo',
        // Bloqueado no se guarda: el usuario no lo ha abierto para cambiarlo.
        // HAY CAMBIO, no "hay valor". Estaba escrito como `midiendo ||
        // textura != null`, que es cierto en cuanto hay algo elegido —
        // aunque acabe de guardarse—, así que el pie no se iba nunca:
        // "no deja de salirme que guarde los cambios aunque ya lo hice".
        //
        // Se compara con lo que tiene la parcela, que es lo guardado.
        hayQueGuardar: !bloqueado && hayCambio,
        guardar,
    }), [bloqueado, midiendo, textura, separacionPreset, separacion, ancho, guardado]);

    // Lo que el usuario decidió, dicho como lo decidió. NO es lo mismo haber
    // elegido un tipo de suelo —una estimación nuestra a partir de su
    // respuesta— que haberlo MEDIDO con cinta: el segundo es su dato y manda
    // sobre el nuestro, y la pantalla tiene que distinguirlos o el número
    // parece salir del mismo sitio en los dos casos.
    const resumenElegido = midiendo
        ? (
            <h3>
                Lo mediste tú: mangueras cada{' '}
                <strong>{separacion || '?'} m</strong> y franja de{' '}
                <strong>{ancho || '?'} m</strong>
            </h3>
        )
        : (
            <h3>
                Tu tierra es{' '}
                <strong>
                    {textura == null && texturaEstimada
                        ? `${texturaEstimada.nombre} (automático)`
                        : (texturas.find((t) => t.id === textura)?.nombre ?? 'sin elegir')}
                </strong>
                {/* Punto, no guion largo: §3.1. Son dos frases. */}
                {fw != null && (
                    <>. Se riega el <strong>{Math.round(fw * 100)} %</strong></>
                )}
            </h3>
        );

    // Solo aplica al goteo: en aspersión no hay bandas, se moja todo.
    if (!esGoteo) return null;

    return (
        <Seccion>
            <SeccionTitulo>
                <Rotulo>Cuánto moja el goteo</Rotulo>
            </SeccionTitulo>

            {bloqueado && (
                <AjusteAsentado resumen={resumenElegido} onAbrir={() => setAbierto(true)} />
            )}

            {!bloqueado && (
            <Renglon lines="none">
                <IonIcon slot="start" icon={informationCircleOutline} color="medium" />
                <Rotulo className="ion-text-wrap">
                    <Nota>
                        El goteo no moja toda la parcela: moja una franja a lo
                        largo de cada manguera y entre franja y franja el suelo
                        queda seco. Regar solo esa parte es lo que abarata el
                        sistema, y por eso hay que saber cuánta es.
                    </Nota>
                </Rotulo>
            </Renglon>
            )}

            {bloqueado ? null : !midiendo ? (
                <>
                    <Renglon lines="none">
                        <Rotulo className="ion-text-wrap">
                            <h3>¿Cómo es tu tierra?</h3>
                            <Nota>
                                De esto depende cuánto se abre el agua a los
                                lados de la manguera, y con eso CADA CUÁNTO
                                VA UNA CINTA: en tierra arenosa el agua casi
                                no se abre y las cintas van más juntas (más
                                metros de cinta); en barrosa se abre más y
                                pueden ir más separadas, sin pasar de las
                                hileras de tu cultivo. El agua que pide tu
                                parcela no cambia: se calcula siempre para
                                el mes más seco.
                            </Nota>
                        </Rotulo>
                    </Renglon>
                    {/* El grupo NO se monta hasta tener la lista.
                        `ion-radio-group` reparte su `value` entre los
                        radios que existen EN ESE MOMENTO, y las texturas
                        llegan del catálogo por red: montándolo vacío, los
                        radios aparecían después y ninguno quedaba marcado.
                        El síntoma era que el suelo ya elegido —la 753 lo
                        tiene guardado— salía en blanco cada vez que se
                        abría la pantalla, y había que volver a elegirlo.

                        La `key` mira el dato GUARDADO (`parcela`), no la
                        selección en curso, para que el grupo se rehaga si
                        ese dato llega DESPUÉS que la lista —el mismo caso
                        al revés.

                        Y `parcela` y no el estado local `textura`: con el
                        estado, la key cambiaba EN CADA CLIC, así que React
                        desmontaba y volvía a montar el grupo entero cada
                        vez que se elegía un suelo. Al remontarse, los radios
                        nacen de nuevo y el `value` no queda repartido: la
                        opción recién marcada aparecía en blanco, como si no
                        se hubiera guardado nada. Reportado así, y de los que
                        más molestan porque parece que el guardado falló
                        cuando lo que falla es el dibujo. */}
                    {texturas.length === 0 ? (
                        <Renglon lines="none">
                            <LatticeLoader soloGlifo cellSize={4} slot="start" />
                            <Nota>Cargando los tipos de suelo…</Nota>
                        </Renglon>
                    ) : (
                        <GrupoRadio
                            key={`suelo-${texturas.length}-${parcela?.textura_suelo_id ?? 'sin'}`}
                            value={textura ?? (texturaEstimada ? AUTO : null)}
                            onIonChange={(e) => setTextura(e.detail.value === AUTO ? null : e.detail.value)}
                        >
                            {/* El texto va DENTRO de la `OpcionRadio`, no al
                                lado: la fila ENTERA es el botón. Con la
                                etiqueta como hermana solo el círculo respondía
                                al toque. Reportado tal cual: "no basta con
                                presionar, debe presionar exactamente la
                                casilla". Círculo a la izquierda, texto a su
                                derecha. */}
                            {texturaEstimada && (
                                <Renglon>
                                    <OpcionRadio value={AUTO}>
                                        <Rotulo className="ion-text-wrap">
                                            <h3>{`Automático: ${texturaEstimada.nombre}`}</h3>
                                            <Nota>
                                                {`Lo estima el mapa de suelos de tu zona (arcilla ${estimado.arcilla} %, arena ${estimado.arena} %). Es aproximado: si conoces tu tierra, elige la que se le parezca.`}
                                            </Nota>
                                        </Rotulo>
                                    </OpcionRadio>
                                </Renglon>
                            )}
                            {texturas.map((t) => (
                                <Renglon key={t.id}>
                                    <OpcionRadio value={t.id}>
                                        <Rotulo className="ion-text-wrap">
                                            {/* El nombre maya junto al genérico. No es
                                                adorno: es el nombre con el que quien
                                                trabaja esa tierra la reconoce, y el que
                                                permite citar de dónde sale la
                                                clasificación (Palma-López y Bautista,
                                                2019, con mapa de todo el estado). */}
                                            <h3>
                                                {t.nombre}
                                                {t.nombre_maya && (
                                                    <span style={{ fontWeight: 400, opacity: 0.75 }}>
                                                        {` · ${t.nombre_maya}`}
                                                    </span>
                                                )}
                                            </h3>
                                            <Nota>{t.como_se_reconoce}</Nota>
                                        </Rotulo>
                                    </OpcionRadio>
                                </Renglon>
                            ))}
                        </GrupoRadio>
                    )}

                    {/* Sin cultivo que sugiera una separación, se ofrece el
                        mismo tipo de preset que la textura de arriba — antes
                        no había NADA que elegir en ese caso, y el resumen de
                        abajo decía la frase vacía "la separación de tu
                        cultivo" aunque no hubiera ningún cultivo diciendo
                        nada. */}
                    {sepSugerida == null && (
                        <>
                            <Renglon lines="none">
                                <Rotulo className="ion-text-wrap">
                                    <h3>¿Qué tan juntas van tus hileras?</h3>
                                    <Nota>
                                        De esto depende cuánta cinta hace falta.
                                    </Nota>
                                </Rotulo>
                            </Renglon>
                            {separacionesDisponibles.length === 0 ? (
                                <Renglon lines="none">
                                    <LatticeLoader soloGlifo cellSize={4} slot="start" />
                                    <Nota>Cargando…</Nota>
                                </Renglon>
                            ) : (
                                <GrupoRadio
                                    // El dato GUARDADO, no la selección en
                                    // curso: con el estado local la key
                                    // cambiaba en cada clic y el grupo se
                                    // remontaba, dejando en blanco la opción
                                    // recién marcada. Mismo fallo que tenía
                                    // el de tipo de suelo, arriba.
                                    key={`separacion-${separacionesDisponibles.length}-${parcela?.separacion_preset_id ?? 'sin'}`}
                                    value={separacionPreset}
                                    onIonChange={(e) => setSeparacionPreset(e.detail.value)}
                                >
                                    {separacionesDisponibles.map((s) => (
                                        <Renglon key={s.id}>
                                            <OpcionRadio value={s.id}>
                                                <Rotulo className="ion-text-wrap">
                                                    <h3>{s.nombre}</h3>
                                                    <Nota>{s.como_se_reconoce}</Nota>
                                                </Rotulo>
                                            </OpcionRadio>
                                        </Renglon>
                                    ))}
                                </GrupoRadio>
                            )}
                        </>
                    )}

                    {/* Lo que se va a usar, dicho con todas sus letras: es una
                        estimación, y de dónde sale cada mitad. */}
                    {texturaActivaId != null && (
                        <Renglon lines="none">
                            <IonIcon slot="start" icon={checkmarkCircleOutline} color="success" />
                            <Rotulo className="ion-text-wrap">
                                <p>
                                    {/* Nunca un guion como "sin dato": §3.1
                                        del sistema de diseño lo prohíbe. Si
                                        falta la cifra se dice que falta. */}
                                    Con eso el cálculo usa mangueras cada{' '}
                                    <strong>
                                        {sepEstimada != null
                                            ? `${sepEstimada} m`
                                            : 'elige abajo qué tan juntas van tus hileras'}
                                    </strong> y una franja mojada de{' '}
                                    <strong>
                                        {anchoSugerido != null
                                            ? `${anchoSugerido} m`
                                            : 'la que dé tu tipo de suelo'}
                                    </strong>
                                    {fw != null && (
                                        <>. Se riega el{' '}
                                            <strong>{Math.round(fw * 100)} %</strong>{' '}
                                            de la superficie</>
                                    )}.
                                </p>
                                <Nota>
                                    {sepPresetM != null
                                        ? 'La separación sale de lo que elegiste arriba.'
                                        : laTierraManda
                                            ? `La separación sale de tu tierra: el agua se abre ${anchoSugerido} m, y para mojar la mitad del suelo va una cinta cada ${sepTierra} m${sepSugerida != null ? ` (tu cultivo admitiría hasta ${sepSugerida} m)` : ''}.`
                                            : (dominante?.marco_siembra_nota
                                                ?? 'La separación sale del marco de siembra de tu cultivo: una cinta por hilera.')}
                                    {' '}Es una estimación: si ya tienes el riego
                                    puesto, medirlo da un número mejor.
                                </Nota>
                            </Rotulo>
                        </Renglon>
                    )}

                    <Renglon lines="none">
                        <Boton variante="claro" tam="sm" icono={createOutline} onClick={() => setMidiendo(true)}>
                            Ya tengo el riego puesto, prefiero medir
                        </Boton>
                    </Renglon>
                </>
            ) : (
                <>
                    <Renglon>
                        <IonIcon slot="start" icon={resizeOutline} color="primary" />
                        {/* ScrubField (bits/): se arrastra para ajustar o se
                            escribe. Vacío arranca en lo sugerido. */}
                        <ScrubField
                            step={0.05} min={0} max={20} unidad=" m"
                            label="De una manguera a la siguiente"
                            defaultValue={sepSugerida || 0.75}
                            value={separacion}
                            onIonInput={(e) => setSeparacion(e.detail.value)}
                        />
                    </Renglon>
                    <Renglon>
                        <IonIcon slot="start" icon={waterOutline} color="primary" />
                        <ScrubField
                            step={0.05} min={0} max={20} unidad=" m"
                            label="Ancho de la franja mojada"
                            defaultValue={anchoSugerido || 0.4}
                            value={ancho}
                            onIonInput={(e) => setAncho(e.detail.value)}
                        />
                    </Renglon>
                    <Renglon lines="none">
                        <Rotulo className="ion-text-wrap">
                            <Nota>
                                Riega un rato y mide en el suelo lo que se mojó a
                                lo ancho, de un borde húmedo al otro.
                                {fwMedida != null && (
                                    <> Con eso se riega el{' '}
                                        <strong>{Math.round(fwMedida * 100)} %</strong>{' '}
                                        de la superficie.</>
                                )}
                            </Nota>
                        </Rotulo>
                    </Renglon>
                    <Renglon lines="none">
                        <Boton variante="claro" tam="sm" onClick={() => setMidiendo(false)}>
                            Todavía no lo tengo, estímalo
                        </Boton>
                    </Renglon>
                </>
            )}

            {/* Sin botón propio cuando lo hay en el pie: dos botones de
                guardar en la misma pantalla, uno por panel y otro general,
                es preguntarle al usuario cuál de los dos vale. */}
            {!bloqueado && !conPie && (
                <Renglon lines="none">
                    <Boton
                        slot="end" tam="sm" icono={saveOutline}
                        cargando={guardando}
                        disabled={!midiendo && textura == null && !texturaEstimada}
                        onClick={guardar}
                    >
                        Guardar
                    </Boton>
                </Renglon>
            )}
        </Seccion>
    );
});

RiegoMedidoPanel.displayName = 'RiegoMedidoPanel';

export default RiegoMedidoPanel;
