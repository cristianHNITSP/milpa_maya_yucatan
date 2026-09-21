/**
 * Iconos de cristal: una loseta de color detrás, inclinada, y un frente
 * esmerilado encima con el icono. Adaptado de React Bits (GlassIcons).
 * En el icono de las tarjetas de datos (KpiCard).
 *
 * Frente al original:
 *   · Colores de la paleta por tokens (`--ion-color-<c>` y sus tonos), no
 *     los degradados HSL fijos.
 *   · `GlassIcon` suelto (un icono, sin botón) para decorar una tarjeta.
 *   · Sin `backdrop-filter` ni 3D: con ellos el frente desaparecía al
 *     recomponer capas (ver GlassIcons.css). El vidrio se imita.
 *   · Con reducir movimiento o en gama baja, sin el giro al pasar por encima
 *     (bits.css / clase `.bits-gama-baja`).
 */
import { IonIcon } from '@ionic/react';
import './GlassIcons.css';

export function GlassIcon({ icon, color = 'primary', tam = '2.5rem', className = '' }) {
    return (
        <span className={`cristal ${className}`.trim()} style={{ '--cristal-tam': tam, '--cristal-c': `var(--ion-color-${color})`, '--cristal-c2': `var(--ion-color-${color}-shade)`, '--cristal-tinta': `var(--ion-color-${color}-contrast)` }} aria-hidden="true">
            <span className="cristal__atras" />
            <span className="cristal__frente"><IonIcon icon={icon} /></span>
        </span>
    );
}
