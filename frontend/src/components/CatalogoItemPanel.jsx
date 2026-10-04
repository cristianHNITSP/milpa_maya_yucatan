import { forwardRef, useImperativeHandle, useMemo, useState } from 'react';
import { IonIcon } from '@ionic/react';
import SquishSwitch from './bits/SquishSwitch';
import { alertCircle, closeOutline, createOutline, timeOutline, refreshOutline } from 'ionicons/icons';
import { useIonAlert } from '@ionic/react';
import { avisoOk, avisoError } from '../utils/avisos';
import { listarVersiones, restaurarVersion, tieneHistorialDeVersiones } from '../utils/catalogoAdmin';
import { confirmarDescarte } from '../utils/confirmarDescarte';
import InputNumero from './InputNumero';
import './CatalogoItemPanel.css';
import GlideSelect, { Opcion } from './bits/GlideSelect';
import { Nota, Campo } from './bits/Seccion';
import Boton from './bits/Boton';

// Cómo se llegó a archivar cada versión, en palabras. 'restauracion' es el
// estado que había JUSTO ANTES de restaurar otra — se guarda para que
// restaurar por error tampoco sea definitivo.
// Para comparar valores del formulario: una `tabla` es una lista de filas, y
// `String()` de dos listas distintas da el mismo "[object Object]".
const comoTexto = (v) => (v !== null && typeof v === 'object' ? JSON.stringify(v) : String(v ?? ''));

// Las filas de una `tabla` con TODAS sus columnas como número; las vacías
// del todo se descartan. `null` si alguna quedó a medias o no es número.
function filasNumericas(filas, columnas) {
    const salida = [];
    for (const fila of filas ?? []) {
        const vacias = columnas.filter((c) => fila?.[c.clave] === '' || fila?.[c.clave] == null);
        if (vacias.length === columnas.length) continue;
        if (vacias.length) return null;
        const numeros = Object.fromEntries(columnas.map((c) => [c.clave, Number(fila[c.clave])]));
        if (Object.values(numeros).some((v) => !Number.isFinite(v))) return null;
        salida.push(numeros);
    }
    return salida;
}

const MOTIVO_VERSION = {
    edicion: 'antes de editar',
    baja: 'al dar de baja',
    restauracion: 'antes de restaurar',
    investigacion: 'rutina de investigación',
};

/**
 * Crear / editar un ítem del catálogo, DESPLEGADO en la propia lista.
 *
 * Es el mismo componente para los tres recursos (bombas, paneles,
 * controladores): los campos se generan desde `pages/data/catalogoCampos.data`,
 * así que la FORMA del formulario vive en un solo sitio y aquí no hay tres
 * versiones de lo mismo. `item` en `null` = crear; con datos = editar.
 *
 * ── Por qué panel y no modal ────────────────────────────────────────────────
 * Nació como `CatalogoItemModal`. Un modal tapa la pantalla para editar una
 * fila de esa misma pantalla: pierdes de vista el listado —qué más hay, en qué
 * fila estabas— y a cambio no ganas nada, porque no es un flujo nuevo, es el
 * mismo dato un nivel más adentro. El modal queda para donde de verdad no cabe
 * desplegar; en una lista siempre cabe.
 *
 * Mismo patrón que `EditarUsuarioPanel`: se abre debajo de su fila empujando el
 * resto, y la altura se anima con `grid-template-rows: 0fr → 1fr` — sin medir
 * con JavaScript, sin un `max-height` inventado que corte el contenido cuando
 * alguien sube el tamaño de letra, y sin `translate` (§1.4). Por eso sigue
 * siendo responsivo solo: la altura la decide el contenido.
 *
 * ── Los campos ──────────────────────────────────────────────────────────────
 * No son `IonItem` dentro de `IonList`. Etiqueta arriba en versalitas, valor
 * debajo, y una línea fina que marca dónde se escribe. Los COMPONENTES siguen
 * los de siempre (el `IonInput` que escribe, el `GlideSelect` que despliega); lo
 * que cambia es cómo se presenta la información alrededor.
 */
const CatalogoItemPanel = forwardRef(({
    abierto, titulo, tituloEditar, campos, item, prefill, recurso, onGuardar, onCerrar, onRestaurado,
    // `({ item, form, editando, cambiar }) => nodo`: lo que se enseña arriba
    // de los campos al editar un ítem que ya existe — la comparación de lo
    // guardado contra lo que se escribe (AdminResumenPage: parámetros y
    // cultivos). `cambiar(clave, valor)` escribe en el formulario.
    vistaPrevia = null,
    // Texto del botón de acción (por defecto "Guardar"). CandidatosPanel lo
    // pasa como "Aprobar" en "Revisar y aprobar": ahí el clic no guarda un
    // borrador, aprueba el candidato — el verbo tiene que decir eso.
    textoGuardar = 'Guardar',
    textoGuardando,
    // Fuerza el arranque en modo EDICIÓN aunque `item` no sea null. Para
    // "Revisar y aprobar" un candidato con producto ya existente
    // (CandidatosPanel.jsx, modo 'actualizar_ficha'): ahí `item` SÍ es un
    // producto real (no se puede usar `prefill`, que es para altas
    // nuevas), pero el modo lectura por defecto es el error equivocado
    // otra vez — "revisar y aprobar" YA es una intención de actuar, no de
    // mirar, y el botón de acción real quedaba escondido detrás de un
    // "Editar" que nadie esperaba tener que pulsar antes. Mismo síntoma
    // que el "no se puede editar ahí mismo" de arriba, en un caso
    // distinto: reportado esta vez como "le di aprobar y no pasa nada".
    editarDeEntrada = false,
}, ref) => {
    // El formulario nace con los valores del ítem, con inicializador perezoso.
    // Que cambie de ítem lo resuelve el `key` con el que la página monta este
    // componente — sin copiar props a estado en un efecto, que es el patrón que
    // React desaconseja y que dejaba lo escrito del ítem anterior.
    //
    // `prefill` es para un alta que YA trae algo escrito de antemano (el
    // candidato descubierto en la web, ver CandidatosPanel.jsx) SIN ser un
    // ítem real: si eso se pasara como `item`, todo lo de abajo (modo
    // lectura, el título "Editar…", el botón de historial con un `id` que
    // no existe) trataría el alta como si fuera la edición de un producto
    // que ya existe. Reportado tal cual: "no se puede editar ahí mismo" —
    // el formulario nacía en modo lectura porque `item` no era `null`.
    const inicial = useMemo(() => {
        const base = {};
        for (const { clave, tipo } of campos) {
            const valor = item ? item[clave] : prefill?.[clave];
            base[clave] = tipo === 'toggle' ? (valor ?? false)
                : tipo === 'tabla' ? (valor ?? []) : (valor ?? '');
        }
        return base;
    }, [campos, item, prefill]);
    const [form, setForm] = useState(inicial);

    // Si de verdad cambió algo. Comparar contra los valores DE ARRANQUE y no
    // usar una bandera de "tocó una tecla": escribir una letra y borrarla deja
    // el formulario igual que estaba, y preguntar ahí por unos cambios que no
    // existen enseña a la gente a descartar el aviso sin leerlo — y entonces
    // no sirve el día que sí hay algo que perder.
    const hayCambios = useMemo(
        () => campos.some(({ clave }) => comoTexto(form[clave]) !== comoTexto(inicial[clave])),
        [campos, form, inicial],
    );

    // Mismo cálculo, pero solo sobre los campos `siempreEditable` — para
    // saber si hay algo que guardar SIN pasar por "Editar" (ver el botón
    // de abajo, en el pie de modo lectura). Reportado: "posteriormente si
    // quiero anexar un link se anexa [...] ahí ya puedo meter los links
    // que yo quiera".
    const hayCambiosSiempreEditable = useMemo(
        () => campos.some(({ clave, siempreEditable }) =>
            siempreEditable && comoTexto(form[clave]) !== comoTexto(inicial[clave])),
        [campos, form, inicial],
    );

    // MODO LECTURA por defecto al abrir un ítem que ya existe: los campos
    // se ven pero no se tocan hasta dar "Editar". Un formulario que nace
    // editable invita a modificar sin querer un dato del catálogo que ya
    // estaba bien — y aquí basta un roce para cambiar un precio.
    // Un ítem NUEVO (item == null) nace editable: no hay nada que leer.
    const [editando, setEditando] = useState(editarDeEntrada || !item);

    // Toda salida pasa por aquí. Sin cambios, cierra sin preguntar: un diálogo
    // para confirmar que no se pierde nada es solo un obstáculo.
    //
    // `setForm(inicial)` (y volver a modo lectura si es edición) al cerrar:
    // esta pieza ya NO se remonta por `key` cada vez que se abre/cierra
    // (ver AdminResumenPage.jsx — se quitó justo por esto, para que la
    // animación CSS tuviera un "antes" del que transicionar). Sin este
    // reseteo a mano, reabrir el mismo panel de alta enseñaría lo que se
    // había escrito y descartado la vez anterior.
    const cerrarConAviso = async () => {
        if (hayCambios && !(await confirmarDescarte())) return;
        setForm(inicial);
        if (item) setEditando(false);
        onCerrar();
    };

    // Le da a quien montó este panel (el botón "Nuevo"/"Editar" de
    // AdminResumenPage) una forma de cerrarlo que pasa por el MISMO aviso
    // de descartar cambios que ya usan la X y "Cancelar" de aquí adentro —
    // reportado: "el botón Nuevo, al presionarlo, cambia su contexto a
    // cerrar el panel — dos formas de cerrarlo, y las dos piden descartar
    // o seguir si hay cambios". Sin esto, ese botón solo podía TOCAR el
    // estado `abierto` desde fuera, sin enterarse de si había algo sin
    // guardar.
    useImperativeHandle(ref, () => ({ cerrar: cerrarConAviso }));

    const [guardando, setGuardando] = useState(false);
    const [presentAlert] = useIonAlert();
    // Versiones archivadas del producto. `null` = panel cerrado, aún no se ha
    // pedido nada: son datos que la mayoría de las veces nadie abre.
    const [versiones, setVersiones] = useState(null);

    const abrirHistorial = async () => {
        if (versiones) { setVersiones(null); return; }
        try {
            setVersiones(await listarVersiones(recurso, item.id));
        } catch (err) {
            avisoError(err, 'No se pudo cargar el historial.');
        }
    };

    const volverAVersion = (v) => presentAlert({
        header: `Volver a la versión ${v.version}`,
        message: 'El estado actual se archiva antes de sobrescribirlo, así que esto también se puede deshacer.',
        buttons: [
            { text: 'Cancelar', role: 'cancel' },
            {
                text: 'Restaurar',
                handler: async () => {
                    try {
                        await restaurarVersion(recurso, item.id, v.version);
                        setVersiones(await listarVersiones(recurso, item.id));
                        onRestaurado?.();
                        avisoOk(`Restaurada la versión ${v.version}.`);
                    } catch (err) {
                        avisoError(err, 'No se pudo restaurar la versión.');
                    }
                },
            },
        ],
    });

    const [error, setError] = useState(null);
    const soloLectura = !editando;

    // Vista previa de un campo `derivado` (hoy solo `clave`, de Cultivo) —
    // minúsculas, sin acentos, solo [a-z0-9_]. Tiene que leerse igual que
    // lo que de verdad va a quedar (app/parcelas/routes.py::_clave_de),
    // aunque la autoridad real es esa función del backend, no esto: si
    // algún día divergen, gana el backend.
    const derivarSlug = (texto) => (texto || '')
        .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
        .toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '');

    const set = (clave) => (e) => {
        const valor = e.detail.value;
        setForm((f) => {
            const siguiente = { ...f, [clave]: valor };
            // Cualquier campo `derivado` que dependa de este se recalcula
            // en el mismo golpe — así el usuario ve la clave cambiar
            // mientras escribe el nombre, no en un segundo paso.
            for (const c of campos) {
                if (c.tipo === 'derivado' && c.derivarDe === clave) {
                    siguiente[c.clave] = derivarSlug(valor);
                }
            }
            return siguiente;
        });
    };
    const setToggle = (clave) => (e) => setForm((f) => ({ ...f, [clave]: e.detail.checked }));
    // Una celda de una `tabla`, añadir una fila vacía o quitar una.
    const setCelda = (clave, i, col) => (e) => setForm((f) => ({
        ...f,
        [clave]: (f[clave] ?? []).map((fila, j) => (j === i ? { ...fila, [col]: e.detail.value } : fila)),
    }));
    const anadirFila = (clave) => setForm((f) => ({ ...f, [clave]: [...(f[clave] ?? []), {}] }));
    const quitarFila = (clave, i) => setForm((f) => ({
        ...f, [clave]: (f[clave] ?? []).filter((_, j) => j !== i),
    }));

    const requeridosVacios = campos
        .filter((c) => c.requerido)
        .filter((c) => !String(form[c.clave] ?? '').trim());

    const guardar = async () => {
        setError(null);
        // Los numéricos vacíos van como `null`, no como cadena vacía: el backend
        // los declara `allow_none=True` y no acepta ''.
        const datos = {};
        for (const { clave, tipo, columnas, label } of campos) {
            const valor = form[clave];
            if (tipo === 'tabla') {
                const filas = filasNumericas(valor, columnas);
                if (filas === null) {
                    setError(`${label}: completa cada fila con números o bórrala`);
                    return;
                }
                datos[clave] = filas.length ? filas : null;
            } else if (tipo === 'numero') {
                datos[clave] = valor === '' || valor === null || valor === undefined ? null : Number(valor);
            } else if (tipo === 'toggle') {
                datos[clave] = Boolean(valor);
            } else {
                datos[clave] = valor === '' ? null : valor;
            }
        }

        setGuardando(true);
        try {
            await onGuardar(datos);
            // Mismo reseteo que `cerrarConAviso` y por el mismo motivo: esta
            // pieza ya no se remonta al cerrarse, así que sin esto la
            // próxima vez que se abra (mismo "Nuevo", ítem ya editado)
            // seguiría enseñando lo recién guardado en vez de partir limpia.
            setForm(inicial);
            // El botón "Agregar" (modo lectura, solo campos
            // `siempreEditable`) NO pasa por aquí siendo `editando` —
            // guarda y se queda ABIERTO, listo para el siguiente enlace,
            // en vez de cerrarse como el "Guardar" normal. Reportado:
            // "si quiero anexar un link se anexa [...] ahí ya puedo meter
            // los links que yo quiera" — uno detrás de otro, sin reabrir
            // el panel cada vez.
            if (editando) {
                if (item) setEditando(false);
                onCerrar();
            }
        } catch (err) {
            setError(err.data?.detalle
                ? Object.values(err.data.detalle).flat().map((t) => String(t).replace(/\.$/, '')).join('. ')
                : err.data?.error || err.message || 'No se pudo guardar.');
        } finally {
            setGuardando(false);
        }
    };

    const campo = ({ clave, label, tipo, opciones, requerido, ayuda, placeholder, siempreEditable, columnas }) => {
        const etiqueta = (
            <span className="campo__etiqueta">
                {label}{requerido && <span className="campo__req" aria-hidden="true"> *</span>}
            </span>
        );

        if (tipo === 'toggle') {
            // El interruptor es la excepción: su etiqueta va al lado, no encima
            // — un conmutador con la etiqueta arriba parece un campo vacío.
            return (
                // <div> y no <label>: el interruptor ya trae su propia etiqueta
                // (bits/SquishSwitch.jsx), y dos <label> anidados no son válidos.
                <div className="campo campo--toggle" key={clave}>
                    <SquishSwitch checked={Boolean(form[clave])} disabled={soloLectura} onIonChange={setToggle(clave)}>
                        {label}
                    </SquishSwitch>
                </div>
            );
        }

        if (tipo === 'tabla') {
            // Varias entradas: <div> y no <label>, que solo puede envolver una.
            const filas = form[clave] ?? [];
            return (
                <div className="campo campo--ancho campo--tabla" key={clave} role="group" aria-label={label}>
                    {etiqueta}
                    {filas.length === 0 && soloLectura && <Nota>Sin datos.</Nota>}
                    {filas.length > 0 && (
                        <div className="campo-tabla" style={{ '--columnas': columnas.length }}>
                            {columnas.map((c) => (
                                <span key={c.clave} className="campo-tabla__cabeza">{c.label}</span>
                            ))}
                            <span aria-hidden="true" />
                            {filas.map((fila, i) => [
                                ...columnas.map((c) => (
                                    <InputNumero
                                        key={`${i}-${c.clave}`}
                                        aria-label={`${c.label}, fila ${i + 1}`}
                                        disabled={soloLectura}
                                        value={fila?.[c.clave] ?? ''}
                                        onIonInput={setCelda(clave, i, c.clave)}
                                    />
                                )),
                                <Boton key={`${i}-quitar`} variante="claro" tam="sm" icono={closeOutline}
                                    disabled={soloLectura} onClick={() => quitarFila(clave, i)}
                                    aria-label={`Quitar la fila ${i + 1}`} />,
                            ])}
                        </div>
                    )}
                    {!soloLectura && (
                        <Boton variante="claro" tam="sm" onClick={() => anadirFila(clave)}>Añadir fila</Boton>
                    )}
                    {ayuda && <Nota className="campo__ayuda">{ayuda}</Nota>}
                </div>
            );
        }

        return (
            <label className={`campo${tipo === 'select' ? ' campo--select' : ''}${tipo === 'textarea' ? ' campo--ancho' : ''}`} key={clave}>
                {etiqueta}
                {tipo === 'select' ? (
                    <GlideSelect
                        value={form[clave] ?? ''}
                        disabled={soloLectura}
                        placeholder={placeholder ?? 'Elige una opción'}
                        onIonChange={set(clave)}
                    >
                        {opciones.map((o) => (
                            <Opcion key={o.valor} value={o.valor}>{o.label}</Opcion>
                        ))}
                    </GlideSelect>
                ) : tipo === 'textarea' ? (
                    <Campo
                        multilinea
                        disabled={soloLectura}
                        value={form[clave] ?? ''}
                        onIonInput={set(clave)}
                    />
                ) : tipo === 'numero' ? (
                    <InputNumero
                        // El stepper propio de InputNumero.jsx reemplaza las
                        // flechitas nativas del navegador (feas, diminutas,
                        // salían hasta deshabilitadas).
                        disabled={(soloLectura && !siempreEditable)}
                        value={form[clave] ?? ''}
                        onIonInput={set(clave)}
                    />
                ) : (
                    <Campo type="text" disabled={(soloLectura && !siempreEditable) || tipo === 'derivado'} value={form[clave] ?? ''} onIonInput={set(clave)} />
                )}
                {/* Reportado: "no dice para qué es cada valor". `ayuda` ya
                    existía en catalogoCampos.data.js (se agregó para
                    Tubería) pero este componente nunca la pintaba — se
                    quedaba solo en los datos. */}
                {(ayuda || tipo === 'derivado') && (
                    <Nota className="campo__ayuda">
                        {ayuda ?? 'Se genera solo, a partir de lo que escribas arriba.'}
                    </Nota>
                )}
            </label>
        );
    };

    return (
        <div className={`panel-edicion${abierto ? ' panel-edicion--abierto' : ''}`}>
            <div className="panel-edicion__caja">
                {/* SIEMPRE montado, nunca `{abierto && (...)}` — a propósito:
                    ese gate estaba atado a la MISMA variable que anima el
                    contenedor de afuera (`panel-edicion--abierto`), así que
                    React montaba/desmontaba este contenido en el MISMO
                    instante en que la clase cambiaba. Sin contenido, no hay
                    nada que la transición de `grid-template-rows` pueda
                    interpolar — la animación de abrir/cerrar nunca se veía,
                    sin importar el `key`. El CSS ya se encarga de ocultarlo
                    (`overflow: hidden` + `grid-template-rows: 0fr`), no hace
                    falta desmontarlo también. */}
                    <div className="panel-edicion__cuerpo">
                        <header className="panel-edicion__cabecera">
                            {/* `titulo`/`tituloEditar` ya vienen resueltos del
                                llamador (AdminResumenPage), con género y
                                número correctos — antes se armaban aquí
                                pegando "Nuevo "/"Editar " al título de la
                                SECCIÓN (siempre plural: "Bombas",
                                "Parámetros del cálculo"…), y salía "Nuevo
                                Parámetros del cálculo", "Nueva Bombas". */}
                            <p className="panel-edicion__quien">
                                {item ? tituloEditar : titulo}
                            </p>
                            <Boton variante="claro" tam="sm" icono={closeOutline} className="sin-medallon" aria-label="Cerrar el formulario" onClick={cerrarConAviso} />
                        </header>

                        {/* Solo ABIERTO: el panel vive montado bajo cada fila, y
                            con la vista previa siempre puesta serían decenas de
                            gráficas ocultas. Montarla al abrir hace además que
                            entre animada mientras el panel se despliega. */}
                        {vistaPrevia && item && abierto && vistaPrevia({
                            item, form, editando: !soloLectura,
                            cambiar: (clave, valor) => setForm((f) => ({ ...f, [clave]: valor })),
                        })}

                        <div className={`panel-edicion__campos panel-catalogo__campos${soloLectura ? ' panel-edicion__campos--lectura' : ''}`}>
                            {campos.map(campo)}
                        </div>

                        {!soloLectura && (error || requeridosVacios.length > 0) && (
                            <p className="panel-edicion__error" role="alert">
                                <IonIcon icon={alertCircle} aria-hidden="true" />
                                {error ?? `Falta ${requeridosVacios.map((c) => c.label.toLowerCase()).join(', ')}.`}
                            </p>
                        )}

                        <div className="panel-edicion__pie">
                            <Nota className="panel-edicion__nota">
                                {soloLectura
                                    ? 'Solo lectura. Da en Editar para cambiar algo.'
                                    : <>Los campos con <span aria-hidden="true">*</span> son obligatorios.</>}
                            </Nota>
                            <div className="panel-edicion__acciones">
                                {soloLectura ? (
                                    <>
                                        <Boton variante="claro" tam="sm" onClick={cerrarConAviso}>Cerrar</Boton>
                                        {/* Solo con ítem existente: uno que
                                            todavía no se ha guardado no tiene
                                            historial que enseñar. */}
                                        {/* Y solo donde ese historial EXISTE.
                                            Cultivo y método de riego no
                                            archivan versiones —la tabla solo
                                            admite equipo, ver
                                            utils/catalogoAdmin.js—, así que el
                                            botón respondía 404 y salía "Eso ya
                                            no existe". Sus cambios quedan en
                                            Auditoría. */}
                                        {item && tieneHistorialDeVersiones(recurso) && (
                                            <Boton variante="claro" tam="sm" icono={timeOutline} onClick={abrirHistorial}>
                                                
                                                {versiones ? 'Ocultar historial' : 'Historial'}
                                            </Boton>
                                        )}
                                        {/* Guarda SOLO lo `siempreEditable` (hoy:
                                            un enlace nuevo de candidato) sin pasar
                                            por "Editar" — ese botón sigue abriendo
                                            el resto del formulario para quien sí
                                            quiera corregir marca/modelo/precio. */}
                                        {hayCambiosSiempreEditable && (
                                            <Boton tam="sm" disabled={guardando} onClick={guardar}>
                                                {guardando ? 'Agregando…' : 'Agregar'}
                                            </Boton>
                                        )}
                                        <Boton tam="sm" icono={createOutline} onClick={() => setEditando(true)}>
                                            
                                            Editar
                                        </Boton>
                                    </>
                                ) : (
                                    <>
                                        {/* Con un ítem existente, "Cancelar" vuelve a
                                            LECTURA en vez de cerrar el panel: se
                                            descarta la edición sin perder de vista el
                                            producto. En uno nuevo no hay lectura a la
                                            que volver, así que cierra. */}
                                        <Boton variante="claro" tam="sm" onClick={async () => {
                                                if (hayCambios && !(await confirmarDescarte())) return;
                                                if (item) { setForm(inicial); setEditando(false); }
                                                else onCerrar();
                                            }}>
                                            Cancelar
                                        </Boton>
                                        <Boton tam="sm" disabled={guardando || requeridosVacios.length > 0} onClick={guardar}>
                                            {guardando ? (textoGuardando ?? `${textoGuardar}…`) : textoGuardar}
                                        </Boton>
                                    </>
                                )}
                            </div>
                        </div>

                        {versiones && (
                            <div className="panel-versiones">
                                <span className="panel-versiones__titulo">Historial de cambios</span>
                                {versiones.length === 0 ? (
                                    <Nota>
                                        Sin cambios archivados todavía. A partir de la próxima
                                        edición quedará registro.
                                    </Nota>
                                ) : versiones.map((v) => (
                                    <div key={v.version} className="panel-versiones__fila">
                                        <span className="panel-versiones__num">v{v.version}</span>
                                        <span className="panel-versiones__motivo">
                                            {MOTIVO_VERSION[v.motivo] ?? v.motivo}
                                        </span>
                                        <span className="panel-versiones__fecha">
                                            {v.creado_en
                                                ? new Date(v.creado_en).toLocaleDateString('es-MX',
                                                    { day: '2-digit', month: 'short', year: '2-digit' })
                                                : 'Sin fecha'}
                                        </span>
                                        <Boton variante="claro" tam="sm" icono={refreshOutline} onClick={() => volverAVersion(v)}>
                                            
                                            Volver a esta
                                        </Boton>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
            </div>
        </div>
    );
});

CatalogoItemPanel.displayName = 'CatalogoItemPanel';

export default CatalogoItemPanel;
