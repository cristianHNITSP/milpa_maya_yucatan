/**
 * Texto que aparece palabra por palabra, desenfocado → nítido. Adaptado de
 * React Bits (BlurText). Frente al original: sin desplazamiento vertical
 * (§1.4: en textos, desenfoque y opacidad, no `translate`), en CSS puro en
 * vez de un `motion.span` por palabra, y con el texto entero para el lector
 * de pantalla. Con reducir movimiento sale quieto (bits.css).
 */
import './bits.css';

export default function BlurText({ text, as: Etiqueta = 'span', className = '', retraso = 90 }) {
    const palabras = String(text ?? '').split(' ');
    return (
        <Etiqueta className={`bits-borroso ${className}`}>
            {/* `key` = el texto: si cambia (otro nombre), vuelve a entrar. */}
            <span key={text} aria-hidden="true">
                {palabras.map((p, i) => (
                    <span key={i} className="bits-borroso__palabra" style={{ animationDelay: `${i * retraso}ms` }}>
                        {p}{i < palabras.length - 1 ? ' ' : ''}
                    </span>
                ))}
            </span>
            <span className="bits-lector">{text}</span>
        </Etiqueta>
    );
}
