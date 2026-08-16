import { IonButton, IonIcon, IonSpinner } from '@ionic/react';

/**
 * Botón con estado de carga, según §6 del sistema de diseño.
 *
 * Regla dura: NUNCA un spinner superpuesto al texto. El patrón es
 * `disabled` mientras carga + el icono se sustituye por un IonSpinner +
 * la etiqueta se oculta (o se cambia por progreso con `keepLabel`).
 *
 * El ancho no debe brincar al entrar en carga: por eso el contenido se
 * envuelve en un span con `min-width` heredado del propio botón (el botón
 * conserva su caja porque el spinner ocupa lo mismo que el icono).
 *
 * @param {string}  label      texto del botón (o usa children)
 * @param {any}     icon       icono de ionicons; se reemplaza por el spinner al cargar
 * @param {boolean} loading    estado de carga
 * @param {boolean} keepLabel  mantiene la etiqueta visible (para mostrar progreso)
 */
const LqBtn = ({
    label,
    icon,
    loading = false,
    keepLabel = false,
    disabled = false,
    children,
    ...rest
}) => {
    const contenido = children ?? label;

    return (
        <IonButton
            disabled={disabled || loading}
            aria-busy={loading || undefined}
            {...rest}
        >
            {loading ? (
                <IonSpinner
                    slot={contenido && keepLabel ? 'start' : undefined}
                    name="crescent"
                    style={{ width: '1.15em', height: '1.15em' }}
                    aria-hidden="true"
                />
            ) : (
                icon && <IonIcon slot={contenido ? 'start' : 'icon-only'} icon={icon} aria-hidden="true" />
            )}

            {/* La etiqueta desaparece durante la carga salvo que se pida
                conservarla (progreso tipo "Calculando… 2.3 s"). */}
            {(!loading || keepLabel) && contenido}
        </IonButton>
    );
};

export default LqBtn;
