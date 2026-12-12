// Valores y etiquetas compartidos entre la API y la página.

type Labels<T extends string> = Record<T, string>;

// ---------- Categorías y unidades ----------
export const CATEGORIES = ['alimentacion', 'salud', 'higiene', 'vestimenta', 'alojamiento', 'logistica', 'otros'] as const;
export type Category = (typeof CATEGORIES)[number];
export const CATEGORY_LABELS: Labels<Category> = {
  alimentacion: 'Alimentación',
  salud: 'Salud',
  higiene: 'Higiene',
  vestimenta: 'Vestimenta',
  alojamiento: 'Alojamiento',
  logistica: 'Transporte y logística',
  otros: 'Otros',
};

export const UNITS = [
  'unidades', 'kg', 'litros', 'galones', 'kits', 'cajas', 'paquetes', 'sobres', 'rollos',
  'prendas', 'pares', 'personas', 'viajes', 'dias', 'horas', 'm2',
] as const;
export type Unit = (typeof UNITS)[number];
export const UNIT_LABELS: Labels<Unit> = {
  unidades: 'unidades',
  kg: 'kg',
  litros: 'litros',
  galones: 'galones',
  kits: 'kits',
  cajas: 'cajas',
  paquetes: 'paquetes',
  sobres: 'sobres',
  rollos: 'rollos',
  prendas: 'prendas',
  pares: 'pares',
  personas: 'personas',
  viajes: 'viajes',
  dias: 'días',
  horas: 'horas',
  m2: 'm²',
};
/** Servicios o espacio (transporte, vehículo, horas, refugio, bodega): no hay nada que fotografiar. */
export const SERVICE_UNITS: readonly string[] = ['personas', 'viajes', 'dias', 'horas', 'm2'] satisfies Unit[];
/** Donar bienes (agua, comida, ropa…) pide al menos una foto; ofrecer solo servicios, no. */
export const needsPhoto = (items: readonly { unit: string }[]) => items.some((it) => !SERVICE_UNITS.includes(it.unit));

// ---------- Urgencia ----------
export const URGENCIES = ['baja', 'media', 'alta', 'critica'] as const;
export type Urgency = (typeof URGENCIES)[number];
export const URGENCY_LABELS: Labels<Urgency> = { baja: 'Baja', media: 'Media', alta: 'Alta', critica: 'Crítica' };
export const URGENCY_RANK: Record<Urgency, number> = { baja: 0, media: 1, alta: 2, critica: 3 };

// ---------- Necesidades ----------
export const BENEFICIARY_TYPES = ['familia', 'comunidad', 'albergue', 'institucion'] as const;
export type BeneficiaryType = (typeof BENEFICIARY_TYPES)[number];
export const BENEFICIARY_LABELS: Labels<BeneficiaryType> = {
  familia: 'Familia o persona',
  comunidad: 'Comunidad o barrio',
  albergue: 'Albergue',
  institucion: 'Institución (escuela, centro de salud…)',
};

export const NEED_STATUSES = ['borrador', 'abierta', 'parcialmente_cubierta', 'cubierta', 'cerrada', 'expirada', 'rechazada'] as const;
export type NeedStatus = (typeof NEED_STATUSES)[number];
export const NEED_STATUS_LABELS: Labels<NeedStatus> = {
  borrador: 'Borrador',
  abierta: 'Abierta',
  parcialmente_cubierta: 'Parcialmente cubierta',
  cubierta: 'Cubierta',
  cerrada: 'Cerrada',
  expirada: 'Expirada',
  rechazada: 'Rechazada',
};
/** Estados en los que una necesidad todavía acepta ofrecimientos. */
export const NEED_OPEN: readonly NeedStatus[] = ['abierta', 'parcialmente_cubierta'];
/** Estados que calcula el sistema a partir de las cantidades. */
export const NEED_AUTO: readonly NeedStatus[] = ['abierta', 'parcialmente_cubierta', 'cubierta'];

// ---------- Donaciones ----------
export const DONATION_STATUSES = [
  'borrador', 'disponible', 'parcialmente_comprometida', 'totalmente_comprometida',
  'parcialmente_entregada', 'entregada', 'cancelada', 'caducada',
] as const;
export type DonationStatus = (typeof DONATION_STATUSES)[number];
export const DONATION_STATUS_LABELS: Labels<DonationStatus> = {
  borrador: 'Borrador',
  disponible: 'Disponible',
  parcialmente_comprometida: 'Parcialmente comprometida',
  totalmente_comprometida: 'Totalmente comprometida',
  parcialmente_entregada: 'Parcialmente entregada',
  entregada: 'Entregada',
  cancelada: 'Cancelada',
  caducada: 'Caducada',
};
export const DONATION_OPEN: readonly DonationStatus[] = ['disponible', 'parcialmente_comprometida'];
export const DONATION_AUTO: readonly DonationStatus[] = [
  'disponible', 'parcialmente_comprometida', 'totalmente_comprometida', 'parcialmente_entregada', 'entregada',
];

export const DELIVERY_MODES = ['entrega', 'retiro', 'centro', 'coordinar'] as const;
export type DeliveryMode = (typeof DELIVERY_MODES)[number];
export const DELIVERY_MODE_LABELS: Labels<DeliveryMode> = {
  entrega: 'El donante lo lleva',
  retiro: 'Hay que retirarlo',
  centro: 'Está en un centro de acopio',
  coordinar: 'A coordinar',
};

// ---------- Verificación (independiente del estado) ----------
export const VERIFICATION_STATUSES = ['sin_verificar', 'en_revision', 'verificada', 'rechazada'] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];
export const VERIFICATION_LABELS: Labels<VerificationStatus> = {
  sin_verificar: 'Sin verificar',
  en_revision: 'En revisión',
  verificada: 'Verificada',
  rechazada: 'Rechazada',
};
export const VERIFIABLE = ['need', 'donation', 'organization', 'user'] as const;
export type VerifiableType = (typeof VERIFIABLE)[number];

// ---------- Compromisos ----------
export const COMMITMENT_STATUSES = ['propuesto', 'aceptado', 'rechazado', 'cancelado', 'cumplido'] as const;
export type CommitmentStatus = (typeof COMMITMENT_STATUSES)[number];
export const COMMITMENT_STATUS_LABELS: Labels<CommitmentStatus> = {
  propuesto: 'Propuesto',
  aceptado: 'Aceptado',
  rechazado: 'Rechazado',
  cancelado: 'Cancelado',
  cumplido: 'Cumplido',
};

// ---------- Entregas ----------
export const DELIVERY_STATUSES = [
  'pendiente_coordinacion', 'coordinada', 'en_preparacion', 'despachada', 'en_transito',
  'recibida_parcial', 'recibida', 'con_incidencia', 'cancelada',
] as const;
export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];
export const DELIVERY_STATUS_LABELS: Labels<DeliveryStatus> = {
  pendiente_coordinacion: 'Pendiente de coordinación',
  coordinada: 'Coordinada',
  en_preparacion: 'En preparación',
  despachada: 'Despachada',
  en_transito: 'En tránsito',
  recibida_parcial: 'Recibida parcialmente',
  recibida: 'Recibida',
  con_incidencia: 'Con incidencia',
  cancelada: 'Cancelada',
};
/** Estados que se pueden elegir a mano (recibida y recibida_parcial solo al confirmar la recepción). */
export const DELIVERY_MANUAL: readonly DeliveryStatus[] = [
  'pendiente_coordinacion', 'coordinada', 'en_preparacion', 'despachada', 'en_transito', 'con_incidencia', 'cancelada',
];
export const DELIVERY_FINAL: readonly DeliveryStatus[] = ['recibida', 'cancelada'];
export const DELIVERY_IN_TRANSIT: readonly DeliveryStatus[] = ['despachada', 'en_transito'];

export const TRANSPORT_MODES = ['donante', 'beneficiario', 'voluntario', 'organizacion', 'otro'] as const;
export type TransportMode = (typeof TRANSPORT_MODES)[number];
export const TRANSPORT_LABELS: Labels<TransportMode> = {
  donante: 'Lo lleva quien dona',
  beneficiario: 'Lo retira quien recibe',
  voluntario: 'Un voluntario',
  organizacion: 'Una organización',
  otro: 'Otro transporte',
};

// ---------- Centros de acopio ----------
export const POINT_TYPES = ['acopio', 'albergue', 'reparto', 'salud'] as const;
export type PointType = (typeof POINT_TYPES)[number];
export const POINT_TYPE_LABELS: Labels<PointType> = {
  acopio: 'Centro de acopio',
  albergue: 'Albergue',
  reparto: 'Punto de reparto',
  salud: 'Atención de salud',
};
export const POINT_STATUSES = ['abierto', 'lleno', 'cerrado'] as const;
export type PointStatus = (typeof POINT_STATUSES)[number];
export const POINT_STATUS_LABELS: Labels<PointStatus> = { abierto: 'Abierto', lleno: 'Sin espacio', cerrado: 'Cerrado' };

// ---------- Organizaciones ----------
export const ORG_KINDS = ['ong', 'fundacion', 'municipio', 'gobierno', 'religiosa', 'empresa', 'comunitaria', 'educativa', 'otra'] as const;
export type OrgKind = (typeof ORG_KINDS)[number];
export const ORG_KIND_LABELS: Labels<OrgKind> = {
  ong: 'ONG',
  fundacion: 'Fundación',
  municipio: 'Municipio / GAD',
  gobierno: 'Institución pública',
  religiosa: 'Organización religiosa',
  empresa: 'Empresa',
  comunitaria: 'Organización comunitaria',
  educativa: 'Institución educativa',
  otra: 'Otra',
};
export const ORG_ROLES = ['admin', 'miembro'] as const;
export type OrgRole = (typeof ORG_ROLES)[number];

// ---------- Llamados (mingas, manos, repartos) ----------
export const CALL_KINDS = ['limpieza', 'manos', 'reparto', 'otro'] as const;
export type CallKind = (typeof CALL_KINDS)[number];
export const CALL_KIND_LABELS: Labels<CallKind> = {
  limpieza: 'Minga de limpieza',
  manos: 'Se necesitan manos',
  reparto: 'Reparto de ayuda',
  otro: 'Otro llamado',
};
/** Lo que se pide llevar a una minga. */
export const BRING_ITEMS = ['botas', 'palas', 'guantes', 'escobas', 'baldes', 'mascarilla', 'agua', 'herramientas'] as const;
export type BringItem = (typeof BRING_ITEMS)[number];
export const BRING_LABELS: Labels<BringItem> = {
  botas: 'Botas de caucho',
  palas: 'Palas',
  guantes: 'Guantes',
  escobas: 'Escobas',
  baldes: 'Baldes',
  mascarilla: 'Mascarilla',
  agua: 'Agua para tomar',
  herramientas: 'Herramientas',
};
export const CALL_STATUSES = ['abierto', 'completo', 'cancelado'] as const;
export type CallStatus = (typeof CALL_STATUSES)[number];

// ---------- Usuarios ----------
export const ROLES = ['ciudadano', 'verificador', 'admin'] as const;
export type Role = (typeof ROLES)[number];
export const ROLE_LABELS: Labels<Role> = { ciudadano: 'Ciudadano', verificador: 'Verificador', admin: 'Administrador' };

// ---------- Denuncias ----------
export const REPORT_REASONS = ['fraude', 'datos_falsos', 'spam', 'duplicado', 'datos_personales', 'inapropiado', 'otro'] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];
export const REPORT_REASON_LABELS: Labels<ReportReason> = {
  fraude: 'Posible fraude o estafa',
  datos_falsos: 'Información falsa',
  spam: 'Spam o publicidad',
  duplicado: 'Publicación duplicada',
  datos_personales: 'Expone datos personales',
  inapropiado: 'Contenido inapropiado',
  otro: 'Otro motivo',
};
export const REPORTABLE = ['need', 'donation', 'organization', 'point', 'message', 'user', 'mark', 'call'] as const;
export type ReportableType = (typeof REPORTABLE)[number];
export const REPORT_STATUSES = ['abierta', 'resuelta', 'descartada'] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];

/** Días sin confirmar tras los que una publicación pide confirmar que sigue vigente. */
export const STALE_DAYS = 15;
export const MAX_ITEMS = 20;
export const MAX_PHOTOS = 6;
