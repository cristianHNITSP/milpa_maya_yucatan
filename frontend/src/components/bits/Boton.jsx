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
 * sitio del icono y desactiva. `adorno`: algo vivo tras el texto (las
 * flechas de "Continuar"), fuera del recorte con puntos suspensivos.
 *
 * `destacado` ya no son luces que recorren el borde (StarBorder): es AGUA —
 * una ola que corre por el fondo del botón y, de vez en cuando, una gota que
 * cae y abre un anillo. Pedido: "más acorde a la temática del proyecto en vez
 * de una animación genérica". Con reducir movimiento o gama baja, la ola
 * queda quieta y sin gota.
 *
 * `destacado` puede decir QUÉ viene ("cada animación según lo que sigue",
 * pedido): `"agua"` (por defecto, regar), `"siembra"` (brotes que crecen de
 * un surco: plantar) o `"pozo"` (un pin que cae y abre un anillo de agua:
 * marcar el pozo).
 */
import { forwardRef, isValidElement, useImperativeHandle, useRef } from 'react';
import { IonIcon } from '@ionic/react';
import LatticeLoader from './LatticeLoader';
import './Boton.css';

const Boton = forwardRef(function Boton({
    children, icono, iconoFin, adorno = null, variante = 'principal', tam = 'md', destacado = false,
    cargando = false, bloque = false, disabled = false, type = 'button', className = '',
    ...resto
}, ref) {
    const btn = useRef(null);
    useImperativeHandle(ref, () => btn.current);
    const soloIcono = !children && (icono || cargando);
    const tema = typeof destacado === 'string' ? destacado : 'agua';
    const clases = [
        'boton', `boton--${variante}`, `boton--${tam}`,
        destacado && 'boton--destacado', bloque && 'boton--bloque', soloIcono && 'boton--icono',
        cargando && 'boton--cargando', className,
    ].filter(Boolean).join(' ');

    return (
        <button ref={btn} type={type} className={clases} disabled={disabled || cargando} aria-busy={cargando || undefined} {...resto}>
            {destacado && !disabled && !cargando && (
                <span className={`boton__agua boton__agua--${tema}`} aria-hidden="true">
                    {tema === 'siembra' ? (
                        <>
                            <span className="boton__surco" />
                            {[0, 1, 2, 3, 4, 5].map((i) => (
                                <span key={i} className="boton__brote" style={{ '--i': i }} />
                            ))}
                        </>
                    ) : tema === 'pozo' ? (
                        <>
                            <span className="boton__ola" />
                            <span className="boton__pin" />
                            <span className="boton__gota boton__gota--pozo" />
                        </>
                    ) : (
                        <>
                            <span className="boton__ola" />
                            <span className="boton__ola boton__ola--atras" />
                            <span className="boton__gota" />
                        </>
                    )}
                </span>
            )}
            <span className="boton__cara">
                {/* Un icono propio (un elemento, p. ej. bits/IconosVivos) se
                    anima solo según el estado del botón —también mientras
                    carga—, así que no se cambia por la hoja de carga. */}
                {isValidElement(icono)
                    ? icono
                    : cargando
                        ? <LatticeLoader soloGlifo grid={3} cellSize={3} gap={1.5} color="currentColor" />
                        : icono && <IonIcon icon={icono} aria-hidden="true" />}
                {children && <span className="boton__texto">{children}</span>}
                {iconoFin && !cargando && <IonIcon icon={iconoFin} aria-hidden="true" />}
                {adorno && !cargando && adorno}
            </span>
        </button>
    );
});

export default Boton;
