import { cache } from 'react';
import { createClient } from '@/lib/supabase/server';
import { MODULOS, type Modulo, type Nivel, type Rol } from '@/lib/modulos';

export { MODULOS, NIVELES } from '@/lib/modulos';
export type { Modulo, Nivel, Rol } from '@/lib/modulos';

export interface Acceso {
  userId: string;
  email: string;
  nombre: string;
  rol: Rol;
  esAdmin: boolean;
  /** Cuenta de un cliente: no entra al sistema interno, solo al portal (/portal). */
  esCliente: boolean;
  /** Cliente al que está atada la cuenta (solo si esCliente). */
  clienteId: string | null;
  nivel: Record<Modulo, Nivel>;
  /** false si todavía no se corrió la migración 0005: se usa el esquema viejo (lector / operador). */
  permisosListos: boolean;
  /** ¿Tiene acceso a algo? (admin, o algún módulo distinto de "sin acceso") */
  activo: boolean;
  puedeVer(m: Modulo): boolean;
  puedeEscribir(m: Modulo): boolean;
  /** Puede cargar algo en al menos un módulo. */
  algunaEscritura: boolean;
}

const todos = (n: Nivel): Record<Modulo, Nivel> => Object.fromEntries(MODULOS.map((m) => [m.key, n])) as Record<Modulo, Nivel>;

/** Perfil con el cliente asignado. Antes de la migración 0026 no existe profiles.cliente_id: se lee sin él. */
async function leerPerfil(supabase: Awaited<ReturnType<typeof createClient>>, id: string) {
  const r = await supabase.from('profiles').select('nombre, rol, cliente_id').eq('id', id).maybeSingle();
  if (!r.error) return { data: r.data as { nombre: string | null; rol: string; cliente_id: string | null } | null };
  const viejo = await supabase.from('profiles').select('nombre, rol').eq('id', id).maybeSingle();
  return { data: viejo.data ? { ...(viejo.data as { nombre: string | null; rol: string }), cliente_id: null } : null };
}

/** Quién es el usuario y qué puede hacer. Una sola consulta por pedido, aunque la pidan el layout y la página. */
export const getAcceso = cache(async (): Promise<Acceso | null> => {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;

  const [perfilRes, permisosRes] = await Promise.all([
    leerPerfil(supabase, user.id),
    supabase.from('permisos').select('modulo, nivel').eq('user_id', user.id),
  ]);
  const rol = (perfilRes.data?.rol ?? 'sin_acceso') as Rol;
  const esCliente = rol === 'cliente';
  const permisosListos = !permisosRes.error;

  let nivel: Record<Modulo, Nivel>;
  if (rol === 'admin') nivel = todos('escritura');
  else if (rol === 'sin_acceso' || esCliente) nivel = todos('ninguno');
  else if (!permisosListos) nivel = todos(rol === 'operador' ? 'escritura' : 'lectura'); // esquema viejo
  else {
    nivel = todos('ninguno');
    for (const p of permisosRes.data ?? []) if (p.modulo in nivel) nivel[p.modulo as Modulo] = p.nivel as Nivel;
  }

  const ver = (m: Modulo) => nivel[m] !== 'ninguno';
  const escribir = (m: Modulo) => nivel[m] === 'escritura';
  return {
    userId: user.id,
    email: user.email ?? '',
    nombre: perfilRes.data?.nombre ?? user.email ?? '',
    rol,
    esAdmin: rol === 'admin',
    esCliente,
    clienteId: esCliente ? perfilRes.data?.cliente_id ?? null : null,
    nivel,
    permisosListos,
    activo: rol === 'admin' || MODULOS.some((m) => ver(m.key)),
    puedeVer: ver,
    puedeEscribir: escribir,
    algunaEscritura: MODULOS.some((m) => escribir(m.key)),
  };
});

/** Rutas que se muestran en el menú lateral según lo que el usuario puede hacer. */
export function rutasVisibles(a: Acceso): string[] {
  const rutas: string[] = MODULOS.filter((m) => a.puedeVer(m.key)).map((m) => m.ruta);
  // "Cargar datos" tiene formularios para estas secciones; sin permiso de carga en ninguna, no se muestra
  if ((['viajes', 'combustible', 'proveedores', 'cheques'] as const).some((m) => a.puedeEscribir(m))) rutas.push('/cargar');
  // Planeación usa el permiso de Pedidos
  if (a.puedeVer('pedidos')) rutas.push('/planeacion');
  // Precios (venta y costo) usa el permiso de Viajes: es lo que alimenta el precio y el costo al cargar un viaje
  if (a.puedeVer('viajes')) rutas.push('/precios');
  // Personal (empleados, pagos del viernes y adelantos): solo administradores
  if (a.esAdmin) rutas.push('/personal', '/viernes');
  // Cobros y pagos semanales: viajes + certificados (cobrar) o + proveedores (pagar)
  if (a.puedeVer('viajes') && (a.puedeVer('certificados') || a.puedeVer('proveedores'))) rutas.push('/cobros-pagos');
  // Rentabilidad muestra márgenes y costos: administradores y quien tenga Caja diaria
  if (a.esAdmin || a.puedeVer('caja')) rutas.push('/rentabilidad');
  if (a.esAdmin) rutas.push('/cashflow', '/usuarios');
  return rutas;
}

/** Texto corto para mostrar el tipo de cuenta en el encabezado. */
export function etiquetaRol(a: Acceso): string {
  if (a.esAdmin) return 'Administrador';
  if (a.esCliente) return 'Cliente';
  return a.activo ? 'Usuario' : 'Sin acceso';
}
