import { useState, useEffect, useRef } from 'react';
import {
    IonModal, IonHeader, IonToolbar, IonTitle, IonButtons, IonButton, IonContent,
    IonFooter, IonProgressBar,
    IonList, IonLabel, IonItem, IonInput, IonSelect, IonSelectOption,
    IonNote, IonIcon, IonSpinner, useIonAlert,
} from '@ionic/react';
import { resizeOutline, locationOutline, leafOutline } from 'ionicons/icons';
import PintorMecates from './PintorMecates';
import { esModoIOS } from '../utils/platform';
import './NuevaParcelaModal.css';
import { gruposDeCultivo } from '../utils/cultivos';
import { areaPoligonoM2, textoMecates, textoArea, centroDe } from '../utils/mecates';
import { celdasMecate, microceldasBorde, hojasVisibles } from '../utils/rejillaMecates';
import { lugarCercano } from '../utils/lugarCercano';

// El catálogo de cultivos (con su color y su Kc) vive en utils/cultivos.js, que
// es quien lo necesita para pintar y para dimensionar. Aquí solo quedan los
// sistemas de riego, que sí son propios de este formulario.
const RIEGOS = ['Goteo', 'Aspersión', 'Microaspersión', 'Manual'];

/**
 * Alta de una parcela recién trazada en el mapa.
 *
 * Lo que el trazado YA SABE se rellena solo y no se pregunta: la superficie,
 * las coordenadas y el municipio (por geocodificación inversa del centro). Al
 * usuario solo se le piden las tres cosas que el mapa no puede deducir —cómo
 * la llama, qué siembra y con qué riega—, y de esas solo el nombre es
 * obligatorio.
 */
// Los tres pasos del alta. En este orden porque cada uno depende del anterior:
// no se puede repartir cultivos sin saber cuánta tierra hay, y los datos de la
// parcela se rellenan al final, cuando ya está decidido lo importante.
//
// `avance` es lo que hace falta para PASAR de ese paso. El paso 1 no pide nada
// (solo confirmar lo medido); el 2 exige al menos un cultivo asignado, porque
// sin eso no hay nada que dimensionar.
const PASOS = [
    { n: 1, titulo: 'Lo que marcaste' },
    { n: 2, titulo: 'Qué siembras' },
    { n: 3, titulo: 'Datos de la parcela' },
];

const NuevaParcelaModal = ({ isOpen, vertices, onGuardar, onCancelar }) => {
    // ── Etapas ──────────────────────────────────────────────────────────────
    //
    // Antes todo vivía en una sola pantalla larga: medida, reparto de cultivos
    // y datos, uno debajo de otro. Además de leerse como un formulario de
    // relleno, tenía un coste real — el mini-mapa del reparto se montaba y
    // empezaba a descargar teselas nada más abrir el modal, aunque el usuario
    // todavía estuviera mirando la superficie y quizá ni llegara a bajar.
    //
    // Con etapas, cada bloque se MONTA al entrar en él (ver el `switch` del
    // render): el mapa no descarga nada hasta que toca repartir. Y cada paso
    // pide una sola decisión, que es como se recorre bien un alta.
    const [paso, setPaso] = useState(1);
    // Hacia dónde fue el último cambio de paso. Solo sirve para orientar la
    // animación (ver NuevaParcelaModal.css): avanzando el paso nuevo crece
    // desde su borde derecho, retrocediendo desde el izquierdo.
    const [sentido, setSentido] = useState('adelante');

    // ── El contenido pesado espera a que ASIENTE la animación ───────────────
    //
    // §11 del sistema de diseño lo dice explícitamente: "animación primero,
    // datos después — disparar el fetch tras la entrada, no durante". Aquí se
    // estaba incumpliendo: al entrar al paso 2, el mini-mapa se montaba a la
    // vez que corría la transición y las dos cosas peleaban por el mismo
    // fotograma — creación del contexto WebGL, descarga de teselas y una
    // animación de 260 ms compitiendo. Se notaba como un tirón justo al
    // cambiar de paso.
    //
    // Con esto, el paso entra limpio y el mapa se monta cuando la animación ya
    // terminó. El retraso iguala la duración de la transición.
    // Se guarda QUÉ paso ha asentado, no un booleano que haya que reiniciar:
    // así el valor se DERIVA comparando con el paso actual y no hace falta un
    // `setState` síncrono dentro del efecto (que dispara renders en cascada, y
    // el linter lo marca con razón).
    const [pasoListo, setPasoListo] = useState(0);
    useEffect(() => {
        const t = setTimeout(() => setPasoListo(paso), 280);
        return () => clearTimeout(t);
    }, [paso]);
    const pasoAsentado = pasoListo === paso;

    const [nombre, setNombre] = useState('');
    // Reparto de cultivos: clave de celda → nombre de cultivo (o SIN_USAR).
    // Sustituye al antiguo selector de UN cultivo para toda la parcela, que no
    // se corresponde con cómo se trabaja una milpa.
    const [celdas, setCeldas] = useState({});
    // Qué mecates el usuario partió en micromecates a mano ("Expandir" en
    // PintorMecates.jsx) — un Set de claves, no un booleano por celda: la
    // inmensa mayoría de una parcela nunca se expande, así que guardar solo
    // las que sí es más chico y más simple de leer.
    const [expandidas, setExpandidas] = useState(new Set());
    const [cicloRiego, setCicloRiego] = useState('Goteo');
    const [municipio, setMunicipio] = useState(null); // null = aún buscando

    const [presentAlert] = useIonAlert();
    // Marca de "esta salida ya está confirmada" (ver `confirmarSalida`). En
    // ref y no en estado: se lee dentro de una promesa que corre entre dos
    // renders, y un `useState` daría el valor viejo justo ahí.
    const saliendoRef = useRef(false);

    const area = vertices.length >= 3 ? areaPoligonoM2(vertices) : 0;
    const centro = centroDe(vertices);
    const grupos = gruposDeCultivo(celdas);
    // Sin un solo mecate sembrado no hay nada que dimensionar, así que guardar
    // se bloquea igual que si faltara el nombre.
    const hayCultivos = grupos.length > 0;

    // Cuántos mecates de la parcela se quedaron SIN tocar (ni cultivo ni
    // "Sin usar") — mismo cálculo que hace PintorMecates.jsx puertas
    // adentro, repetido aquí porque `guardar()` necesita saberlo ANTES de
    // guardar, no solo mientras se pinta. Antes se podía guardar con
    // mecates a medio repartir sin que nada lo señalara (reportado:
    // "tampoco avisa de nada, ¿estás seguro de dejarlo vacío?").
    const sinTocar = vertices.length >= 3
        ? (() => {
            const completas = celdasMecate(vertices, vertices[0]);
            const clavesCompletas = new Set(completas.map((c) => c.clave));
            const base = [...completas, ...microceldasBorde(vertices, vertices[0], clavesCompletas)];
            return hojasVisibles(base, expandidas).length - Object.keys(celdas).length;
        })()
        : 0;

    // Municipio por el centro del polígono. Se pide al ABRIR y no en cada
    // pulsación: Nominatim es un servicio público compartido y el modal puede
    // quedarse abierto un rato mientras el usuario escribe el nombre.
    useEffect(() => {
        if (!isOpen || !centro) return;
        let vigente = true;
        const control = new AbortController();
        // No hace falta reiniciar `municipio` aquí: `limpiar()` ya lo deja en
        // null al cerrar el modal, así que al abrirse siempre entra en null.
        lugarCercano(centro[0], centro[1], control.signal)
            .then((lugar) => { if (vigente) setMunicipio(lugar || ''); })
            // Sin red o abortado: se deja vacío y el usuario lo escribe. No es
            // motivo para impedir que guarde su parcela.
            .catch(() => { if (vigente) setMunicipio(''); });
        return () => { vigente = false; control.abort(); };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isOpen]);

    // Al cerrarse queda listo para la siguiente parcela. Sin esto, la segunda
    // que trazara el usuario aparecía con el nombre de la primera.
    const limpiar = () => {
        saliendoRef.current = false;
        setPaso(1);
        setNombre('');
        setCeldas({});
        setExpandidas(new Set());
        setCicloRiego('Goteo');
        setMunicipio(null);
    };

    const guardarDeVerdad = () => {
        onGuardar({
            nombre: nombre.trim(),
            celdas,
            // Igual que `celdas`: sin esto, al reabrir la parcela los mecates
            // que se partieron a mano volverían a verse como un solo cuadro
            // de 20×20, con el cultivo repartido entre sus hijos "perdido" a
            // ojos de la rejilla (seguiría en `celdas`, pero apuntando a
            // claves que ya no se generan). Se guarda como ARRAY: un Set no
            // sobrevive un JSON.stringify (localStorage, ver
            // utils/parcelasGuardadas.js).
            expandidas: [...expandidas],
            // El ancla de la rejilla se guarda con la parcela: sin ella, al
            // reabrirla las claves de las celdas apuntarían a otros cuadros
            // (ver utils/rejillaMecates.js).
            origenRejilla: vertices[0],
            // Cultivo "principal" —el de más mecates— solo para las vistas que
            // enseñan uno solo (la tarjeta de Mis Parcelas). El reparto real
            // vive en `celdas`.
            cultivo: grupos.length
                ? grupos.reduce((a, b) => (b.mecates > a.mecates ? b : a)).cultivo
                : 'Sin asignar',
            cicloRiego,
            municipio: (municipio || 'Yucatán').trim(),
            coords: centro,
            areaM2: Math.round(area),
            poligono: vertices,
            // Nace sin dimensionar: existe el terreno, pero nadie ha corrido
            // aún el cálculo del sistema de riego. `propuesta` ausente es lo
            // que lee MecateDetalleModal para decir "Falta dimensionar".
            estadoProyecto: 'Borrador',
        });
        limpiar();
    };

    // Con mecates a medio repartir, se confirma antes de guardar en vez de
    // guardar directo sin decir nada (reportado: "tampoco avisa de nada,
    // ¿estás seguro de dejarlo vacío?"). Sin mecates sueltos, se guarda de
    // una — no hay nada que confirmar.
    const guardar = () => {
        if (sinTocar <= 0) { guardarDeVerdad(); return; }
        presentAlert({
            header: 'Quedan mecates sin repartir',
            message: `${sinTocar} mecates de tu parcela no tienen cultivo ni "Sin usar" asignado. `
                + 'Puedes guardar así y repartirlos más tarde.',
            buttons: [
                { text: 'Seguir pintando', role: 'cancel' },
                { text: 'Guardar así', handler: guardarDeVerdad },
            ],
        });
    };

    // Qué hace falta para salir de cada paso. El 1 no pide nada —solo
    // confirmar lo medido—; el 2 exige al menos un cultivo, porque sin eso no
    // hay nada que dimensionar; el 3, el nombre.
    const puedeSeguir = paso === 1 || (paso === 2 ? hayCultivos : nombre.trim().length > 0);

    const cancelar = () => { limpiar(); onCancelar(); };

    // ¿Se puede cerrar el alta ahora mismo? Sale del paso 1 sin preguntar
    // —todavía no se ha hecho nada— y pregunta en cuanto hay reparto de
    // mecates o un nombre escrito, que es el trabajo que `backdropDismiss`
    // ya protegía de un toque despistado.
    //
    // Devuelve una PROMESA porque es lo que `canDismiss` de Ionic espera para
    // poder frenar el gesto de bajar la hoja: mientras no resuelva, el modal
    // no se cierra, y si resuelve `false` vuelve a su sitio solo. La misma
    // función sirve para el botón "Cancelar" del paso 1, así que la pregunta
    // se escribe una vez y vale para las dos salidas.
    // ¿Hay algo que se perdería al cerrar? Es lo que decide si el cierre
    // pregunta o no — y también cómo se comporta el ARRASTRE (ver `canDismiss`
    // en el modal, más abajo).
    const hayTrabajo = Object.keys(celdas).length > 0 || nombre.trim().length > 0;

    const confirmarSalida = () => new Promise((resolver) => {
        // Ya se dijo que sí. `canDismiss` se consulta TAMBIÉN cuando el cierre
        // viene de que el padre pone `isOpen` a false —que es justo lo que hace
        // "Cancelar" tras aceptar—, así que sin esta marca la pregunta salía
        // dos veces seguidas para la misma salida.
        if (saliendoRef.current) { resolver(true); return; }
        if (!hayTrabajo) { resolver(true); return; }
        presentAlert({
            header: '¿Descartar esta parcela?',
            message: 'Se perderá el reparto de cultivos que llevas hecho. El trazado del '
                + 'mapa se queda como está.',
            buttons: [
                { text: 'Seguir aquí', role: 'cancel', handler: () => resolver(false) },
                { text: 'Descartar', role: 'destructive', handler: () => resolver(true) },
            ],
            // Si la alerta se cierra por fuera (tecla Escape, toque en el
            // fondo) no se ha dicho que sí: se queda donde estaba.
            onDidDismiss: (ev) => { if (!ev.detail?.role) resolver(false); },
        });
    });

    // El botón "Cancelar" del paso 1 pasa por la misma pregunta y, si se
    // acepta, cierra la hoja — `dismiss()` dispara `onDidDismiss`, que es
    // quien limpia y avisa al padre.
    const salir = async () => {
        if (!(await confirmarSalida())) return;
        saliendoRef.current = true;
        cancelar();
    };

    const esUltimo = paso === PASOS.length;
    const avanzar = () => {
        if (esUltimo) { guardar(); return; }
        setSentido('adelante');
        setPaso(paso + 1);
    };
    const textoAccion = esUltimo ? 'Guardar' : 'Continuar';
    // Por qué está bloqueado. Un botón inerte sin explicación es de los estados
    // más frustrantes que hay, así que el motivo se dice siempre.
    const motivoBloqueo = paso === 2
        ? 'Asigna al menos un cultivo para continuar'
        : 'Ponle un nombre a la parcela';

    return (
        // `backdropDismiss={false}`: aquí se pinta el reparto de cultivos mecate
        // a mecate, y un toque despistado en el fondo tiraba el modal y se
        // llevaba todo ese trabajo por delante (visto en pruebas: al fallar un
        // toque junto al borde del mini-mapa).
        //
        // ── Salir desde cualquier paso ──────────────────────────────────────
        // Con `breakpoints` el modal es una HOJA de Ionic: nace a pantalla
        // completa (`initialBreakpoint={1}`) y se puede BAJAR para cerrarla,
        // con el dedo o con el ratón desde el asa. Eso resuelve lo que se
        // reportó —"para cancelar tengo que darle a atrás hasta el principio"—
        // sin meter un segundo botón en la esquina izquierda, que era lo
        // confuso.
        //
        // En ESCRITORIO también, a propósito. Se probó dejarlo allí como modal
        // normal centrado y se prefirió la hoja: "me gustaba más el modal de
        // antes que podía bajarse, salía más info y no estabas como en un
        // modal flotante". Lo que fallaba en escritorio era la sensación del
        // arrastre, no la idea; se ajusta con CSS (ver NuevaParcelaModal.css:
        // la hoja ocupa el alto entero y el asa tiene una diana grande).
        //
        // El clic fuera se deja habilitado ADEMÁS del arrastre, porque en un
        // escritorio es lo primero que se intenta. Los dos caminos pasan por la
        // misma pregunta.
        //
        // ── `canDismiss`: por qué NO es siempre la función ──────────────────
        // Se reportó que en escritorio la hoja "no baja con el ratón, no se
        // siente fluido". No era el ratón: era esto.
        //
        // En el gesto de hoja de Ionic (@ionic/core, modal/gestures/sheet.js)
        // hay una bandera `canDismissBlocksGesture`, que se enciende cuando
        // `canDismiss` NO es `true` —una función cuenta como bloqueo—. Con ella
        // encendida y `breakpoints=[0, 1]`, el umbral a partir del cual aplica
        // resistencia elástica sale en 0, o sea DESDE EL PRIMER PÍXEL: todo el
        // arrastre pasa por `calculateSpringStep`. Medido: 560 px de recorrido
        // del ratón movían la hoja 19 px. Es el "no baja" exactamente.
        //
        // Es deliberado por parte de Ionic —una hoja que pregunta antes de
        // cerrarse no debe poder tirarse de un manotazo— pero se estaba
        // pagando SIEMPRE, también en el paso 1, donde no hay nada que
        // proteger. Así que el guardián se pone solo cuando hay algo que
        // perder: sin reparto ni nombre, `true` y el arrastre sigue al puntero
        // 1:1. Con reparto, vuelve la resistencia (que ahí sí avisa de que esa
        // hoja no se tira sin más) y al soltar Ionic llama a la función, que
        // abre la pregunta.
        <IonModal
            className="alta-parcela"
            isOpen={isOpen}
            onDidDismiss={cancelar}
            backdropDismiss
            breakpoints={[0, 1]}
            initialBreakpoint={1}
            handle
            canDismiss={hayTrabajo ? confirmarSalida : true}
        >
            <IonHeader>
                <IonToolbar>
                    <IonButtons slot="start">
                        {/* En el primer paso se abandona el alta; en los demás
                            se retrocede. Un único botón que cambia de papel,
                            que es como se comporta la esquina izquierda de una
                            barra de navegación.

                            Se probó poner "Cancelar" AL LADO del botón de
                            atrás, para poder abandonar desde cualquier paso.
                            Se descartó: dos botones juntos en la misma esquina,
                            uno que retrocede un paso y otro que lo tira todo,
                            se confunden entre sí (reportado). La salida desde
                            cualquier paso existe, pero por el gesto de bajar la
                            hoja — ver `breakpoints` más abajo. */}
                        {paso === 1
                            ? <IonButton onClick={salir}>Cancelar</IonButton>
                            : <IonButton onClick={() => { setSentido('atras'); setPaso(paso - 1); }}>Atrás</IonButton>}
                    </IonButtons>
                    <IonTitle>{PASOS[paso - 1].titulo}</IonTitle>

                    {/* ── Dónde vive la acción principal, por piel (§14) ──────
                        En iOS, la acción de una hoja modal va en la BARRA DE
                        NAVEGACIÓN, arriba a la derecha, en negrita y azul del
                        sistema: es lo que hacen Contactos al crear un contacto
                        o Calendario al crear un evento. Un botón de bloque al
                        pie es vocabulario de Material y era justo lo que hacía
                        que la pantalla no se leyera como iOS.

                        En Material se queda abajo, a ancho completo, que es su
                        convención. Los tokens son los mismos; lo que cambia es
                        la forma. */}
                    {esModoIOS() && (
                        <IonButtons slot="end">
                            <IonButton strong disabled={!puedeSeguir} onClick={avanzar}>
                                {textoAccion}
                            </IonButton>
                        </IonButtons>
                    )}
                </IonToolbar>
                {/* Progreso con el componente nativo (§1.5), no con puntos o
                    barras dibujadas a mano. Debajo del toolbar es donde iOS y
                    Material lo ponen, y así ocupa alto solo mientras hace
                    falta. */}
                <IonProgressBar value={paso / PASOS.length} />
            </IonHeader>

            <IonContent>
                {/* Cada paso se MONTA solo al llegar a él. No es un `display:
                    none` sobre todo el árbol: el mini-mapa del paso 2 abre
                    conexiones y descarga teselas en cuanto existe, y ese
                    trabajo no debe ocurrir mientras el usuario está en el paso
                    1 —puede no llegar nunca al 2, o cancelar antes—. */}

                {/* ── 1. Lo que marcaste ─────────────────────────────────────
                    Lectura, no campos: es el resultado del trazado. Si el
                    usuario quiere otra superficie vuelve al mapa y la traza
                    otra vez; un número editable haría creer que el dibujo se
                    ajusta a lo que escriba. */}
                {paso === 1 && (
                    <div key="paso1" className={`alta-parcela__paso alta-parcela__paso--${sentido} lq-stagger`}>
                        <IonList inset>
                            <IonItem>
                                <IonIcon slot="start" icon={resizeOutline} color="primary" />
                                <IonLabel>Superficie</IonLabel>
                                <IonNote slot="end" style={{ fontWeight: 700 }}>{textoMecates(area)}</IonNote>
                            </IonItem>
                            <IonItem>
                                <IonIcon slot="start" icon={leafOutline} color="medium" />
                                <IonLabel>Equivale a</IonLabel>
                                <IonNote slot="end">{textoArea(area)}</IonNote>
                            </IonItem>
                            <IonItem lines="none">
                                <IonIcon slot="start" icon={locationOutline} color="medium" />
                                <IonLabel>Esquinas marcadas</IonLabel>
                                <IonNote slot="end">{vertices.length}</IonNote>
                            </IonItem>
                        </IonList>

                        <IonNote className="ion-margin" style={{ display: 'block', fontSize: '0.78rem' }}>
                            Comprueba que es la tierra que querías marcar. En el
                            siguiente paso repartes qué se siembra en cada mecate.
                        </IonNote>
                    </div>
                )}

                {/* ── 2. Reparto de cultivos ─────────────────────────────────
                    Va antes de los datos porque es la decisión que da sentido
                    al resto: de aquí salen las áreas y los Kc con los que se
                    dimensiona el sistema de riego. */}
                {paso === 2 && (
                    <div key="paso2" className={`alta-parcela__paso alta-parcela__paso--${sentido} ion-padding`}>
                        {/* Hasta que la transición asienta se enseña un hueco
                            del mismo alto que el mapa: sin él, el contenido
                            aparecería de golpe empujando la paleta hacia abajo
                            —un salto peor que el tirón que se quería evitar—. */}
                        {!pasoAsentado && <div className="alta-parcela__reserva" aria-hidden="true" />}
                        {pasoAsentado && <PintorMecates
                            vertices={vertices}
                            celdas={celdas}
                            onCambio={setCeldas}
                            expandidas={expandidas}
                            onCambioExpandidas={setExpandidas}
                        />}
                    </div>
                )}

                {/* ── 3. Datos de la parcela ─────────────────────────────── */}
                {paso === 3 && (
                    <div key="paso3" className={`alta-parcela__paso alta-parcela__paso--${sentido} lq-stagger`}>
                        <IonList inset>
                            <IonItem>
                                <IonInput
                                    label="Nombre"
                                    labelPlacement="stacked"
                                    placeholder="Por ejemplo, Parcela del cenote"
                                    value={nombre}
                                    onIonInput={(e) => setNombre(e.detail.value)}
                                    maxlength={40}
                                    autocapitalize="sentences"
                                />
                            </IonItem>
                            <IonItem>
                                <IonSelect
                                    label="Riego"
                                    labelPlacement="stacked"
                                    value={cicloRiego}
                                    onIonChange={(e) => setCicloRiego(e.detail.value)}
                                >
                                    {RIEGOS.map((r) => <IonSelectOption key={r} value={r}>{r}</IonSelectOption>)}
                                </IonSelect>
                            </IonItem>
                            <IonItem lines="none">
                                {/* Se rellena solo con el poblado más cercano, pero
                                    queda editable: la geocodificación inversa acierta
                                    el poblado, no siempre el municipio, y quien
                                    siembra ahí lo sabe mejor. */}
                                {/* SOLO LECTURA: sale de la geocodificación inversa
                                    sobre las coordenadas que se acaban de
                                    trazar, así que ya está resuelto y no hay
                                    nada que teclear. Editable invitaba a
                                    cambiarlo a mano y a que dejara de
                                    corresponderse con el punto marcado, que es
                                    de donde salen los datos de clima del
                                    dimensionamiento. */}
                                <IonInput
                                    label="Municipio"
                                    labelPlacement="stacked"
                                    placeholder={municipio === null ? 'Buscando…' : 'Sin determinar'}
                                    value={municipio ?? ''}
                                    readonly
                                />
                                {municipio === null && <IonSpinner slot="end" name="dots" />}
                            </IonItem>
                        </IonList>

                        <IonNote className="ion-margin" style={{ display: 'block', fontSize: '0.78rem' }}>
                            Se guarda en este dispositivo. Todavía no se calcula el sistema de
                            riego; eso es un paso aparte.
                        </IonNote>
                    </div>
                )}
                {/* En iOS la acción vive arriba y no hay pie donde explicar por
                    qué está bloqueada, así que el motivo se dice al final del
                    contenido — cerca de lo que hay que completar, no de un
                    botón que está en la otra punta de la pantalla. */}
                {esModoIOS() && !puedeSeguir && (
                    <IonNote className="ion-margin" style={{ display: 'block', fontSize: '0.78rem' }}>
                        {motivoBloqueo}
                    </IonNote>
                )}
            </IonContent>

            {/* Pie SOLO en Material (ver el comentario de la cabecera): allí la
                acción principal a ancho completo abajo es la convención. En iOS
                este bloque no se monta y la acción vive en la barra. */}
            {!esModoIOS() && (
                <IonFooter>
                    <IonToolbar>
                        <IonButton
                            expand="block"
                            strong
                            className="ion-margin-horizontal"
                            disabled={!puedeSeguir}
                            onClick={avanzar}
                        >
                            {textoAccion}
                        </IonButton>
                        {!puedeSeguir && (
                            <IonNote className="ion-margin-horizontal" style={{ display: 'block', fontSize: '0.75rem', paddingBottom: '0.4rem' }}>
                                {motivoBloqueo}
                            </IonNote>
                        )}
                    </IonToolbar>
                </IonFooter>
            )}

        </IonModal>
    );
};

export default NuevaParcelaModal;
