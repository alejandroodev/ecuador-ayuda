// Valores y etiquetas compartidos entre la API y la página.

export const CATEGORIES = ['agua', 'alimentos', 'ropa', 'medicinas', 'higiene', 'abrigo', 'limpieza', 'otro'] as const;
export type Category = (typeof CATEGORIES)[number];
export const CATEGORY_LABELS: Record<Category, string> = {
  agua: 'Agua',
  alimentos: 'Alimentos',
  ropa: 'Ropa',
  medicinas: 'Medicinas',
  higiene: 'Higiene',
  abrigo: 'Abrigo y frazadas',
  limpieza: 'Limpieza',
  otro: 'Otro',
};

export const URGENCIES = ['baja', 'media', 'alta', 'critica'] as const;
export type Urgency = (typeof URGENCIES)[number];
export const URGENCY_LABELS: Record<Urgency, string> = {
  baja: 'Baja',
  media: 'Media',
  alta: 'Alta',
  critica: 'Crítica',
};

export const REQUEST_STATUSES = ['abierto', 'en_proceso', 'atendido', 'cerrado'] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];
export const REQUEST_STATUS_LABELS: Record<RequestStatus, string> = {
  abierto: 'Abierto',
  en_proceso: 'En proceso',
  atendido: 'Atendido',
  cerrado: 'Cerrado',
};

export const OFFER_STATUSES = ['disponible', 'asignada', 'entregada', 'retirada'] as const;
export type OfferStatus = (typeof OFFER_STATUSES)[number];
export const OFFER_STATUS_LABELS: Record<OfferStatus, string> = {
  disponible: 'Disponible',
  asignada: 'Asignada',
  entregada: 'Entregada',
  retirada: 'Retirada',
};

export const DELIVERY_STATUSES = ['pendiente', 'en_camino', 'entregado', 'cancelado'] as const;
export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];
export const DELIVERY_STATUS_LABELS: Record<DeliveryStatus, string> = {
  pendiente: 'Pendiente',
  en_camino: 'En camino',
  entregado: 'Entregado',
  cancelado: 'Cancelado',
};

export const POINT_TYPES = ['acopio', 'albergue', 'reparto', 'salud'] as const;
export type PointType = (typeof POINT_TYPES)[number];
export const POINT_TYPE_LABELS: Record<PointType, string> = {
  acopio: 'Centro de acopio',
  albergue: 'Albergue',
  reparto: 'Punto de reparto',
  salud: 'Atención de salud',
};

export const ALERT_KINDS = ['lluvia', 'ayuda'] as const;
export type AlertKind = (typeof ALERT_KINDS)[number];
export const ALERT_KIND_LABELS: Record<AlertKind, string> = {
  lluvia: 'Alerta de lluvia',
  ayuda: 'Aviso de ayuda',
};

export const ALERT_LEVELS = ['info', 'verde', 'amarillo', 'naranja', 'rojo'] as const;
export type AlertLevel = (typeof ALERT_LEVELS)[number];

export const ROLES = ['admin', 'coordinador'] as const;
export type Role = (typeof ROLES)[number];
export const ROLE_LABELS: Record<Role, string> = {
  admin: 'Administrador',
  coordinador: 'Coordinador',
};
