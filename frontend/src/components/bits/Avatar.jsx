/**
 * La cara de la cuenta: la foto si la hay, las iniciales si no, y una silueta
 * para el invitado (no tiene nombre que abreviar). Un círculo tintado de la
 * marca, del tamaño que se pida (px, o cualquier medida CSS: '6rem').
 */
import { IonIcon } from '@ionic/react';
import { person } from 'ionicons/icons';
import './Avatar.css';

const inicialesDe = (perfil) => {
    const n = (perfil?.nombre ?? '').trim();
    const a = (perfil?.apellido_paterno ?? '').trim();
    return `${n[0] ?? ''}${a[0] ?? ''}`.toUpperCase() || (perfil?.email?.[0] ?? '').toUpperCase();
};

export default function Avatar({ perfil, invitado = false, tam = 32, className = '' }) {
    const foto = !invitado && perfil?.avatar_url;
    const ini = invitado ? '' : inicialesDe(perfil);
    return (
        <span className={`avatar ${className}`.trim()} style={{ '--avatar-tam': typeof tam === 'number' ? `${tam}px` : tam }} aria-hidden="true">
            {foto
                ? <img src={foto} alt="" loading="lazy" decoding="async" />
                : ini
                    ? <span className="avatar__ini">{ini}</span>
                    : <IonIcon icon={person} />}
        </span>
    );
}
