import { NotificationCentre } from '@/components/devl/notification-centre'
import { AVISOS_CENTRO } from './datos'
import { Hojita } from './Hojita'

/**
 * La campana: el centro de avisos de devl, en español y con las cosas de
 * SIMDES. Pestañas (todos, del equipo, sin leer), agrupado por día, marcar
 * leído, archivar con deshacer y solicitudes que se contestan ahí mismo.
 * Lo que avisa el asistente lo firma Hojita. Al pie, "Ver más
 * notificaciones" lleva a la pantalla completa.
 */
export default function Avisos({ verMas, onCambio }) {
  return (
    <NotificationCentre notifications={AVISOS_CENTRO} onVerMas={verMas}
      onRequest={() => onCambio?.(-1)}
      hojita={(animo, tam) => <Hojita animo={animo} tam={tam} sombra={false} />}
      className="size-9 rounded-full border-0 bg-transparent text-muted-foreground shadow-none hover:bg-accent hover:text-foreground sm:size-9 dark:bg-transparent" />
  )
}
