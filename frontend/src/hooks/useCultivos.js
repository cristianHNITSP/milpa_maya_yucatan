import { useEffect, useState } from 'react';
import { obtenerCultivos, onCambioCultivos } from '../utils/cultivos';

/**
 * El catálogo de cultivos, como estado. Sirve de dependencia de los `useMemo`
 * que colorean mecates: sin él, memorizar esos derivados dejaba los colores
 * del primer render si el catálogo llegaba después.
 */
export function useCultivos() {
    const [cultivos, setCultivos] = useState(obtenerCultivos);
    useEffect(() => onCambioCultivos((lista) => setCultivos(lista)), []);
    return cultivos;
}
