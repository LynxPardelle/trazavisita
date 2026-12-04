export type Status = 'requested' | 'assigned' | 'in_progress' | 'completed' | 'cancelled';
export const statusText: Record<Status, string> = {
  requested: 'Por asignar', assigned: 'Asignada', in_progress: 'En visita', completed: 'Cerrada', cancelled: 'Cancelada'
};
export type Order = {
  id: string; client: string; service: string; address: string; version: number; status: Status;
  assignment?: {unitId: string; startsAt: string; endsAt: string}; evidenceId?: string
};

function localInstant(value: string) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) throw new Error('Indica la fecha y hora de la visita.');
  const pad = (n: number) => String(n).padStart(2, '0');
  const local = date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()) + 'T' +
    pad(date.getHours()) + ':' + pad(date.getMinutes());
  if (local !== value || date.getMinutes() % 15 !== 0) throw new Error('Elige un horario local válido en intervalos de 15 minutos.');
  return date;
}

export function schedule(unitId: string, starts: string, ends: string) {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(unitId.trim())) throw new Error('Usa letras, números, guion o guion bajo para identificar la unidad.');
  const start = localInstant(starts);
  const end = localInstant(ends);
  const minutes = (end.getTime() - start.getTime()) / 60_000;
  if (minutes < 15 || minutes > 480) throw new Error('La visita debe durar entre 15 minutos y 8 horas.');
  return {unitId: unitId.trim(), startsAt: start.toISOString(), endsAt: end.toISOString()};
}

export function validateFile(file: File | null) {
  if (!file || !['image/jpeg', 'image/png', 'application/pdf'].includes(file.type) || file.size <= 0 || file.size > 5 * 1024 * 1024)
    throw new Error('Selecciona un archivo JPG, PNG o PDF de hasta 5 MiB.');
  return file;
}
