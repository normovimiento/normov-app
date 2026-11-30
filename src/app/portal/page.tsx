import { createClient } from '@/lib/supabase/server';
import { getAcceso } from '@/lib/permisos';
import { hoyAR } from '@/lib/periodo';
import { MisPedidos, type PedidoPortal, type CatalogoPortal } from './mis-pedidos';

export const dynamic = 'force-dynamic';

const ABIERTOS = ['a_confirmar', 'pendiente', 'realizado', 'remitado'];

interface Fila {
  id: string; numero: number; obra_id: string | null; fecha_entrega: string | null; estado: PedidoPortal['estado'];
  nota: string | null; respuesta: string | null; creado: string; obras: { nombre: string } | null;
  materiales_otros?: { descripcion: string; cantidad: number }[];
  autor: string | null; confirmado: string | null; creado_por?: string | null;
}

/** Fecha y hora en Tucumán, para mostrar cuándo se pidió y cuándo se confirmó. */
const fechaHora = (iso: string | null) => iso
  ? new Date(iso).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
  : null;

export default async function Portal() {
  const acceso = await getAcceso();
  if (!acceso?.esCliente) return null; // el layout ya redirige
  if (!acceso.clienteId) {
    return (
      <>
        <h1>Portal de clientes</h1>
        <div className="banner">Tu cuenta todavía no está vinculada a un cliente. Avisanos y la habilitamos.</div>
      </>
    );
  }
  const supabase = await createClient();
  // creado_por existe desde la migración 0028: si todavía no está, se lee sin él
  const pedir = async (campos: string) => Promise.all([
    supabase.from('pedidos').select(campos).in('estado', ABIERTOS).order('numero', { ascending: false }).limit(200),
    supabase.from('pedidos').select(campos).in('estado', ['completado', 'cancelado']).order('numero', { ascending: false }).limit(15),
  ]);
  const base = 'id,numero,obra_id,fecha_entrega,estado,nota,respuesta,creado,autor,confirmado,materiales_otros,obras(nombre)';
  let [abiertosRes, cerradosRes] = await pedir(base + ',creado_por');
  if (abiertosRes.error) [abiertosRes, cerradosRes] = await pedir(base);
  const [clienteRes, obrasRes, materialesRes] = await Promise.all([
    supabase.from('clientes').select('razon_social').eq('id', acceso.clienteId).maybeSingle(),
    supabase.from('obras').select('id,nombre').order('nombre').limit(1000),
    supabase.from('materiales').select('id,nombre,unidad,en_portal').order('nombre').limit(500),
  ]);
  if (abiertosRes.error) {
    return (
      <>
        <h1>Portal de clientes</h1>
        <div className="banner err">El portal todavía no está disponible. Avisanos y lo revisamos.</div>
      </>
    );
  }

  const filas = [...((abiertosRes.data ?? []) as unknown as Fila[]), ...((cerradosRes.data ?? []) as unknown as Fila[])];
  const ids = filas.map((f) => f.id);
  const avanceRes = ids.length
    ? await supabase.from('v_pedido_avance').select('pedido_id,material_id,pedido,entregado').in('pedido_id', ids)
    : { data: [] };
  const materiales = new Map((materialesRes.data ?? []).map((m) => [m.id as string, { nombre: m.nombre as string, unidad: m.unidad as string, enPortal: m.en_portal === true }]));
  const itemsDe = new Map<string, PedidoPortal['items']>();
  for (const a of (avanceRes.data ?? []) as { pedido_id: string; material_id: string; pedido: number; entregado: number }[]) {
    const m = materiales.get(a.material_id);
    const lista = itemsDe.get(a.pedido_id) ?? [];
    lista.push({ materialId: a.material_id, material: m?.nombre ?? '—', unidad: m?.unidad ?? 'm3', pedido: Number(a.pedido), entregado: Number(a.entregado) });
    itemsDe.set(a.pedido_id, lista);
  }

  const pedidos: PedidoPortal[] = filas.map((f) => ({
    id: f.id, numero: f.numero, obraId: f.obra_id, obra: f.obras?.nombre ?? null, fechaEntrega: f.fecha_entrega, estado: f.estado,
    nota: f.nota, respuesta: f.respuesta, creado: fechaHora(f.creado) ?? '', otros: f.materiales_otros ?? [],
    autor: f.autor, esMio: f.creado_por === acceso.userId, confirmado: fechaHora(f.confirmado),
    items: (itemsDe.get(f.id) ?? []).sort((x, y) => x.material.localeCompare(y.material)),
  }));
  const cat: CatalogoPortal = {
    obras: (obrasRes.data ?? []).map((o) => ({ id: o.id as string, nombre: o.nombre as string })),
    // El menú muestra solo los visibles en el portal (los demás se leen para nombrar lo que ya está en sus pedidos)
    materiales: [...materiales].filter(([, m]) => m.enPortal).map(([id, m]) => ({ id, nombre: m.nombre, unidad: m.unidad })),
  };

  return (
    <>
      <h1>{clienteRes.data?.razon_social ?? 'Mis pedidos'}</h1>
      <p className="lede">
        Hacé tus pedidos con la fecha estimada de entrega y seguí cuánto te entregamos de cada material. Un pedido nuevo
        queda <strong>a confirmar</strong> hasta que lo revisemos; mientras tanto lo podés modificar o cancelar.
      </p>
      <MisPedidos pedidos={pedidos} cat={cat} hoy={hoyAR()} />
    </>
  );
}
