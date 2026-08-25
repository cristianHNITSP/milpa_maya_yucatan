// Saludo por hora del día — "Buenos días" / "Buenas tardes" / "Buenas
// noches", en español de México. Cortes de horario simples (mañana hasta
// mediodía, tarde hasta que oscurece, noche el resto) — no hace falta nada
// más fino que la hora local del propio dispositivo.
export function saludoPorHora(fecha = new Date()) {
    const hora = fecha.getHours();
    if (hora < 12) return 'Buenos días';
    if (hora < 19) return 'Buenas tardes';
    return 'Buenas noches';
}
