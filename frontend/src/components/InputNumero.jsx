import { IonIcon } from '@ionic/react';
import { Campo } from './bits/Seccion';
import { chevronUp, chevronDown } from 'ionicons/icons';
import './InputNumero.css';

/**
 * Un campo numérico (el `Campo` del kit) SIN las flechitas nativas del navegador (que son
 * diminutas, de otro estilo y salen hasta en los campos deshabilitados) y
 * CON un stepper propio: dos chevrones apilados a la derecha, del tamaño y
 * el tono del resto de la app. Reportado: "esa flecha horrible nativa del
 * navegador, quítalo y modifica el componente para que tenga flechas
 * propias... debe verse mega profesional".
 *
 * Contrato casi idéntico al de `IonInput` para no tocar cada sitio: se le
 * pasan `value`, `onIonInput`/`onIonChange`, `disabled`, `step`, `min`,
 * `max` igual que antes. El stepper sintetiza el MISMO `{ detail: { value } }`
 * que emite IonInput, así que el handler de quien llama no cambia.
 */
const num = (v) => {
    const n = parseFloat(v);
    return Number.isFinite(n) ? n : null;
};

const InputNumero = ({
    value, onIonInput, onIonChange, disabled,
    step = 1, min, max, className = '', ...resto
}) => {
    // `labelPlacement` era de IonInput: no llega al <input>.
    delete resto.labelPlacement;
    const paso = num(step) ?? 1;
    const tope = num(max);
    const piso = num(min);

    const mover = (dir) => {
        const base = num(value) ?? piso ?? 0;
        // Redondeo al múltiplo del paso para que 0.30 + 0.05 no dé 0.35000001.
        const bruto = Math.round((base + dir * paso) / paso) * paso;
        let n = Number(bruto.toFixed(10));
        if (tope != null) n = Math.min(n, tope);
        if (piso != null) n = Math.max(n, piso);
        const evento = { detail: { value: String(n) } };
        onIonInput?.(evento);
        onIonChange?.(evento);
    };

    return (
        <div className={`input-numero ${disabled ? 'input-numero--inerte' : ''} ${className}`.trim()}>
            {/* El campo del kit (bits/Seccion `Campo`), el mismo que el resto de
                los formularios; `labelPlacement` era de IonInput y ya no aplica. */}
            <Campo
                type="number"
                inputMode="decimal"
                value={value}
                disabled={disabled}
                step={step}
                min={min}
                max={max}
                onIonInput={onIonInput}
                onIonChange={onIonChange}
                {...resto}
            />
            {!disabled && (
                <div className="input-numero__pasos" aria-hidden="true">
                    <button type="button" tabIndex={-1} className="input-numero__paso" onClick={() => mover(1)}>
                        <IonIcon icon={chevronUp} />
                    </button>
                    <button type="button" tabIndex={-1} className="input-numero__paso" onClick={() => mover(-1)}>
                        <IonIcon icon={chevronDown} />
                    </button>
                </div>
            )}
        </div>
    );
};

export default InputNumero;
