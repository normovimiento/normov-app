'use server';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { getAcceso } from '@/lib/permisos';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export type Resultado = { error: string | null };

export interface PedidoClienteInput {
  id: string | null;
  obraId: string | null;
  /** Nombre de una obra nueva (si no eligió una de las suyas). */
  obraNueva: string;
  fechaEntrega: string;
  items: { materialId: string; cantidad: number }[];
  /** Materiales que no están en el menú: el cliente escribe cuál necesita ("Otro"). */
  otros: { descripcion: string; cantidad: number }[];
  nota: string;
}

/** Las validaciones de verdad (que la obra y el pedido sean suyos, fechas, cantidades) las hace la base. */
async function cuentaCliente() {
  const a = await getAcceso();
  return a?.esCliente && a.clienteId ? a : null;
}

export async function guardarPedidoCliente(p: PedidoClienteInput): Promise<Resultado> {
  if (!(await cuentaCliente())) return { error: 'Tu cuenta no está habilitada para hacer pedidos.' };
  if (p.id && !UUID.test(p.id)) return { error: 'Pedido inválido.' };
  if (p.obraId && !UUID.test(p.obraId)) return { error: 'Obra inválida.' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.fechaEntrega)) return { error: 'Elegí la fecha estimada de entrega.' };
  const items = p.items.filter((i) => i.materialId);
  const otros = p.otros.map((o) => ({ descripcion: o.descripcion.trim(), cantidad: o.cantidad }));
  if (!items.length && !otros.length) return { error: 'Agregá al menos un material.' };
  if (otros.some((o) => !o.descripcion)) return { error: 'Escribí qué material necesitás en "Otro".' };
  if (otros.some((o) => !(o.cantidad > 0))) return { error: 'Cada material necesita una cantidad mayor a cero.' };
  if (items.some((i) => !UUID.test(i.materialId) || !(i.cantidad > 0))) return { error: 'Cada material necesita una cantidad mayor a cero.' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('cliente_guardar_pedido', {
    p_id: p.id, p_obra: p.obraNueva.trim() ? null : p.obraId || null, p_obra_nueva: p.obraNueva.trim() || null,
    p_fecha: p.fechaEntrega, p_items: items.map((i) => ({ material_id: i.materialId, cantidad: i.cantidad })), p_otros: otros, p_nota: p.nota.trim() || null,
  });
  if (error) return { error: error.message };
  revalidatePath('/portal');
  revalidatePath('/pedidos');
  return { error: null };
}

export async function cancelarPedidoCliente(id: string): Promise<Resultado> {
  if (!(await cuentaCliente())) return { error: 'Tu cuenta no está habilitada para hacer pedidos.' };
  if (!UUID.test(id)) return { error: 'Pedido inválido.' };
  const supabase = await createClient();
  const { error } = await supabase.rpc('cliente_cancelar_pedido', { p_id: id });
  if (error) return { error: error.message };
  revalidatePath('/portal');
  revalidatePath('/pedidos');
  return { error: null };
}
