/**
 * Los botones de la app. Adaptado de React Bits: StarBorder (dos luces que
 * recorren el borde, para la acción destacada de una pantalla).
 *
 *     <Boton icono={calculatorOutline} onClick={calcular}>Calcular</Boton>
 *     <Boton variante="claro" tam="sm" icono={downloadOutline}>Descargar</Boton>
 *     <Boton destacado cargando={generando}>Generar PDF</Boton>
 *
 * Sin el filo especular (SpecularButton) que seguía al cursor por el
 * borde: quitado a petición del usuario ("no me gusta... quítalo por
 * completo").
 *
 * Variantes: `principal` (lleno de marca), `secundario` (tinte de marca),
 * `claro` (solo texto), `peligro`. `cargando` pone un LatticeLoader en el
 * sitio del icono y desactiva. Con reducir movimiento o gama baja, sin
 * luces que recorren.
 */
import { forwardRef, useImperativeHandle, useRef } from 'react';
import { IonIcon } from '@ionic/react';
import LatticeLoader from './LatticeLoader';
import './Boton.css';

const Boton = forwardRef(function Boton({
    children, icono, iconoFin, variante = 'principal', tam = 'md', destacado = false,
    cargando = false, bloque = false, disabled = false, type = 'button', className = '',
    ...resto
}, ref) {
    const btn = useRef(null);
    useImperativeHandle(ref, () => btn.current);
    const soloIcono = !children && (icono || cargando);
    const clases = [
        'boton', `boton--${variante}`, `boton--${tam}`,
        destacado && 'boton--destacado', bloque && 'boton--bloque', soloIcono && 'boton--icono',
        cargando && 'boton--cargando', className,
    ].filter(Boolean).join(' ');

    return (
        <button ref={btn} type={type} className={clases} disabled={disabled || cargando} aria-busy={cargando || undefined} {...resto}>
            {destacado && !disabled && !cargando && (
                <>
                    <span className="boton__estrella boton__estrella--abajo" aria-hidden="true" />
                    <span className="boton__estrella boton__estrella--arriba" aria-hidden="true" />
                </>
            )}
            <span className="boton__cara">
                {cargando
                    ? <LatticeLoader soloGlifo grid={3} cellSize={3} gap={1.5} color="currentColor" />
                    : icono && <IonIcon icon={icono} aria-hidden="true" />}
                {children && <span className="boton__texto">{children}</span>}
                {iconoFin && !cargando && <IonIcon icon={iconoFin} aria-hidden="true" />}
            </span>
        </button>
    );
});

export default Boton;
