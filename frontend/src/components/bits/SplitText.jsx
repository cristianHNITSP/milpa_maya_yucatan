/**
 * Texto que aparece palabra por palabra, SUBIENDO. Adaptado de React Bits
 * (SplitText). Era un BlurText (desenfocado → nítido) y se cambió: sobre un
 * texto quieto el desenfoque se leía borroso, no como movimiento (pedido
 * del usuario). En CSS puro en vez de un `motion.span` por palabra, y con el
 * texto entero para el lector de pantalla. Con reducir movimiento sale quieto
 * (bits.css).
 */
import './bits.css';

export default function SplitText({ text, as: Etiqueta = 'span', className = '', retraso = 90 }) {
    const palabras = String(text ?? '').split(' ');
    return (
        <Etiqueta className={`bits-palabras ${className}`}>
            {/* `key` = el texto: si cambia (otro nombre), vuelve a entrar. */}
            <span key={text} aria-hidden="true">
                {palabras.map((p, i) => (
                    <span key={i} className="bits-palabras__palabra" style={{ animationDelay: `${i * retraso}ms` }}>
                        {p}{i < palabras.length - 1 ? ' ' : ''}
                    </span>
                ))}
            </span>
            <span className="bits-lector">{text}</span>
        </Etiqueta>
    );
}
