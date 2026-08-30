// La rejilla de indicadores ("mosaicos") — SIMDES.
//
// Estaba escrita tres veces —Mi Resumen, Administración y los esqueletos— con
// los mismos números copiados a mano. Son valores delicados (el sistema de
// diseño §5.3 pide expresamente no "simplificarlos" sin leer el porqué), y
// tenerlos por triplicado garantizaba que un ajuste llegara a dos sitios y al
// tercero no: el esqueleto dejaba de cuadrar con lo que venía después.
//
// ── Por qué estos números ───────────────────────────────────────────────
//
// `IonGrid` e `IonCol` traen relleno RESPONSIVO por defecto —cambia con el
// ancho de la ventana—, así que el borde de las tarjetas se movía solo y no
// coincidía con el de las listas. Se fijan en píxeles para que sean iguales en
// cualquier pantalla.
//
// El hueco ENTRE tarjetas es el relleno de la columna a los dos lados: 6 + 6
// son 12 px. Y el borde EXTERIOR se cancela con un margen negativo del mismo
// tamaño, para que la primera y la última tarjeta queden a ras del cuerpo.
//
// Antes el grid llevaba 10 px de relleno lateral, que sumados a los 6 de la
// columna daban los 16 con los que las listas iban sangradas. Ya no hay
// sangrado en ninguna parte —todo va de borde a borde—, así que lo que tiene
// que cuadrar es el cero.
const HUECO = 6;

export const kpiColStyle = {
    padding: HUECO,
    margin: 0,
    '--ion-grid-column-padding': `${HUECO}px`,
};

export const kpiGridStyle = {
    // El vertical también es responsivo por omisión y aquí no hace falta.
    paddingTop: 0,
    paddingBottom: 0,
    paddingLeft: 0,
    paddingRight: 0,
    // Cancela el relleno de las columnas de los extremos. Sin esto las
    // tarjetas quedan metidas 6 px y vuelven a desalinearse con el cuerpo,
    // que es justo lo que se estaba corrigiendo.
    marginLeft: -HUECO,
    marginRight: -HUECO,
};
