import Boton from '../bits/Boton';

/**
 * Botón con estado de carga, según §6 del sistema de diseño. Hoy es una capa
 * fina sobre bits/Boton que conserva la API de cuando envolvía un IonButton
 * (`fill`, `color`, `size`, `expand`), para que sus usos no cambien.
 *
 * Regla dura: NUNCA un spinner superpuesto al texto. Mientras carga, el
 * icono se sustituye por el LatticeLoader de Boton y el botón se desactiva;
 * la etiqueta se queda (el ancho no brinca).
 *
 * @param {string}  label      texto del botón (o usa children)
 * @param {any}     icon       icono de ionicons; se reemplaza al cargar
 * @param {boolean} loading    estado de carga
 * @param {boolean} keepLabel  (compatibilidad) la etiqueta ya se conserva siempre
 */
const LqBtn = ({
    label,
    icon,
    loading = false,
    // eslint-disable-next-line no-unused-vars
    keepLabel = false,
    disabled = false,
    fill,
    color,
    size,
    expand,
    className = '',
    children,
    ...rest
}) => {
    const peligro = color === 'danger';
    const variante = fill === 'clear' ? 'claro'
        : fill === 'outline' ? (peligro ? 'peligro' : 'secundario')
            : (peligro ? 'peligro' : 'principal');
    const clases = [className, fill === 'clear' && peligro && 'boton--tinta-peligro'].filter(Boolean).join(' ');
    return (
        <Boton
            variante={variante}
            tam={size === 'small' ? 'sm' : size === 'large' ? 'lg' : 'md'}
            bloque={expand === 'block' || expand === 'full'}
            icono={icon}
            cargando={loading}
            disabled={disabled}
            className={clases}
            {...rest}
        >
            {children ?? label}
        </Boton>
    );
};

export default LqBtn;
