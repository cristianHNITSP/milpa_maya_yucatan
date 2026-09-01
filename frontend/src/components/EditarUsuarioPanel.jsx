import { forwardRef, useImperativeHandle, useState, useMemo } from 'react';
import { IonButton, IonInput, IonSelect, IonSelectOption, IonNote, IonIcon } from '@ionic/react';
import { alertCircle, closeOutline, createOutline } from 'ionicons/icons';
import './EditarUsuarioPanel.css';
import { confirmarDescarte } from '../utils/confirmarDescarte';

/**
 * Edición de un usuario, DENTRO de la propia lista.
 *
 * ── Por qué no es un modal ──────────────────────────────────────────────────
 * Fue un `IonAlert`, luego una hoja modal, y las dos estaban mal por el mismo
 * motivo: un modal TAPA la pantalla para editar una fila de esa misma pantalla.
 * Pierdes de vista el listado —quién más hay, en qué fila estabas— y a cambio
 * no ganas nada: no hay un flujo nuevo, es el mismo dato un nivel más adentro.
 *
 * El modal es el último recurso, para cuando de verdad no cabe desplegar. Aquí
 * cabe: el panel se abre DEBAJO de la fila que tocaste, empujando el resto,
 * como un acordeón. No te vas a ningún sitio, así que tampoco tienes que
 * volver.
 *
 * ── Cómo se anima sin medir nada ────────────────────────────────────────────
 * Con `grid-template-rows: 0fr → 1fr` (ver el CSS). Es lo que permite animar de
 * "cerrado" a "la altura que haga falta" sin JavaScript que mida, sin un
 * `max-height` inventado que corte el contenido cuando alguien sube el tamaño
 * de letra, y sin `translate` (§1.4). Y por eso mismo sigue siendo responsivo
 * solo: la altura la decide el contenido, no un número escrito a mano.
 *
 * ── Qué se manda ────────────────────────────────────────────────────────────
 * Solo lo que CAMBIÓ. Es un PATCH y se comporta como tal: si no tocas el correo
 * no viaja, así que no dispara la comprobación de duplicado ni queda en
 * auditoría como si hubiera cambiado.
 */
const EditarUsuarioPanel = forwardRef(({
    usuario,
    rolesAsignables,
    puedeAsignarAdmin,
    onGuardar,
    onCerrar,
    error,
}, ref) => {
    // El formulario nace con los valores de quien se está editando, con un
    // inicializador perezoso — SIN copiar props a estado en un efecto, que es el
    // patrón que React desaconseja (`react-hooks/set-state-in-effect`).
    //
    // Que cambie de usuario lo resuelve el `key` con el que la página monta este
    // componente (ver AdminResumenPage): al cambiar el id, React lo REHACE y el
    // inicializador vuelve a correr. Sin eso quedaría lo escrito de la persona
    // anterior.
    const inicial = useMemo(() => ({
        nombre: usuario?.nombre ?? '',
        apellidoPaterno: usuario?.apellido_paterno ?? '',
        apellidoMaterno: usuario?.apellido_materno ?? '',
        email: usuario?.email ?? '',
        rol: usuario?.rol ?? '',
    }), [usuario]);
    const [form, setForm] = useState(inicial);

    // Si de verdad cambió algo. Contra los valores DE ARRANQUE y no con una
    // bandera de "tocó una tecla": escribir una letra y borrarla deja el
    // formulario igual, y preguntar ahí por cambios que no existen enseña a
    // descartar el aviso sin leerlo — y entonces no sirve el día que sí hay
    // algo que perder. Aquí importa doble: se está editando la cuenta de otra
    // persona.
    const hayCambios = useMemo(
        () => Object.keys(inicial).some((k) => String(form[k] ?? '') !== String(inicial[k] ?? '')),
        [form, inicial],
    );

    // Toda salida pasa por aquí. Sin cambios cierra directo: un diálogo para
    // confirmar que no se pierde nada es solo un obstáculo.
    const cerrarConAviso = async () => {
        if (hayCambios && !(await confirmarDescarte())) return;
        onCerrar();
    };

    // Le da a quien montó este panel una forma de cerrarlo que SÍ pasa por
    // el aviso de descartar — reportado: volver a tocar la fila para
    // cerrarla (AdminResumenPage.jsx::alternarUsuario) cerraba DIRECTO,
    // saltándose este mismo aviso que si usan la X y "Cerrar" de aquí
    // adentro. Con esto, ese camino externo puede pedir lo mismo en vez de
    // tener el suyo propio (y distinto).
    useImperativeHandle(ref, () => ({ cerrar: cerrarConAviso }));

    // MODO LECTURA por defecto, igual que en el catálogo
    // (CatalogoItemPanel.jsx): los campos se ven pero no se tocan hasta dar
    // "Editar". Un formulario que nace editable invita a cambiar sin querer
    // un dato de una cuenta ajena, y aquí basta un roce para reasignar un
    // rol o alterar el correo con el que alguien entra.
    const [editando, setEditando] = useState(false);
    const soloLectura = !editando;

    const set = (clave) => (e) => setForm((f) => ({ ...f, [clave]: e.detail.value ?? '' }));
    const nombreVacio = !form.nombre.trim();

    // Los roles que este usuario puede ASIGNAR. Un técnico no ve 'admin' en la
    // lista: el servidor lo rechaza igual (403), pero ofrecer una opción que va
    // a fallar es peor que no ofrecerla.
    const opciones = rolesAsignables.filter((r) => r !== 'admin' || puedeAsignarAdmin);

    return (
        // La rejilla de una sola fila es el truco de la animación: pasa de `0fr`
        // a `1fr` y el navegador interpola la altura REAL del contenido. El hijo
        // lleva `overflow: hidden` para que lo de dentro no asome mientras tanto.
        <div className={`panel-edicion${usuario ? ' panel-edicion--abierto' : ''}`}>
            <div className="panel-edicion__caja">
                {usuario && (
                    <div className="panel-edicion__cuerpo">
                        <header className="panel-edicion__cabecera">
                            {/* A quién editas. Equivocarse de persona es el error
                                caro de esta pantalla, así que va primero. */}
                            <p className="panel-edicion__quien">{usuario.email}</p>
                            <IonButton
                                fill="clear"
                                size="small"
                                className="sin-medallon"
                                aria-label="Cerrar la edición"
                                onClick={cerrarConAviso}
                            >
                                <IonIcon slot="icon-only" icon={closeOutline} />
                            </IonButton>
                        </header>

                        <div className={`panel-edicion__campos${soloLectura ? ' panel-edicion__campos--lectura' : ''}`}>
                            <label className="campo">
                                <span className="campo__etiqueta">Nombre</span>
                                <IonInput
                                    disabled={soloLectura}
                                    value={form.nombre}
                                    maxlength={150}
                                    onIonInput={set('nombre')}
                                    className={!soloLectura && nombreVacio ? 'ion-invalid ion-touched' : ''}
                                />
                            </label>

                            <label className="campo">
                                <span className="campo__etiqueta">Apellido paterno</span>
                                <IonInput disabled={soloLectura} value={form.apellidoPaterno} maxlength={100} onIonInput={set('apellidoPaterno')} />
                            </label>

                            <label className="campo">
                                <span className="campo__etiqueta">Apellido materno</span>
                                <IonInput disabled={soloLectura} value={form.apellidoMaterno} maxlength={100} onIonInput={set('apellidoMaterno')} />
                            </label>

                            <label className="campo">
                                <span className="campo__etiqueta">Correo</span>
                                <IonInput
                                    type="email"
                                    inputmode="email"
                                    autocapitalize="off"
                                    disabled={soloLectura}
                                    value={form.email}
                                    maxlength={254}
                                    onIonInput={set('email')}
                                />
                            </label>

                            {/* El rol, ELEGIDO. Antes se tecleaba a mano. */}
                            <label className="campo campo--select">
                                <span className="campo__etiqueta">Rol</span>
                                <IonSelect
                                    value={form.rol}
                                    placeholder="Sin rol asignado"
                                    interface="action-sheet"
                                    cancelText="Cancelar"
                                    disabled={soloLectura}
                                    onIonChange={set('rol')}
                                >
                                    {opciones.map((r) => (
                                        <IonSelectOption key={r} value={r}>{r}</IonSelectOption>
                                    ))}
                                </IonSelect>
                            </label>
                        </div>

                        {!soloLectura && (nombreVacio || error) && (
                            <p className="panel-edicion__error" role="alert">
                                <IonIcon icon={alertCircle} aria-hidden="true" />
                                {nombreVacio ? 'El nombre no puede quedar vacío.' : error}
                            </p>
                        )}

                        <div className="panel-edicion__pie">
                            <IonNote className="panel-edicion__nota">
                                {soloLectura
                                    ? 'Solo lectura. Da en Editar para cambiar algo.'
                                    : 'Se guarda solo lo que cambies.'}
                            </IonNote>
                            <div className="panel-edicion__acciones">
                                {soloLectura ? (
                                    <>
                                        <IonButton fill="clear" size="small" onClick={cerrarConAviso}>Cerrar</IonButton>
                                        <IonButton size="small" onClick={() => setEditando(true)}>
                                            <IonIcon slot="start" icon={createOutline} />
                                            Editar
                                        </IonButton>
                                    </>
                                ) : (
                                    <>
                                        {/* Cancelar vuelve a LECTURA, no cierra: se
                                            descarta la edición sin perder de vista
                                            a quién se estaba mirando. */}
                                        <IonButton
                                            fill="clear"
                                            size="small"
                                            // Volver a lectura DESCARTA lo escrito, así que pasa
                                            // por el mismo aviso que cerrar. Y se reponen los
                                            // valores de arranque: sin eso, al dar "Editar" otra
                                            // vez reaparecía lo que se acababa de descartar.
                                            onClick={async () => {
                                                if (hayCambios && !(await confirmarDescarte())) return;
                                                setForm(inicial);
                                                setEditando(false);
                                            }}
                                        >
                                            Cancelar
                                        </IonButton>
                                        <IonButton
                                            size="small"
                                            disabled={nombreVacio}
                                            onClick={() => onGuardar(form)}
                                        >
                                            Guardar
                                        </IonButton>
                                    </>
                                )}
                            </div>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
});

EditarUsuarioPanel.displayName = 'EditarUsuarioPanel';

export default EditarUsuarioPanel;
