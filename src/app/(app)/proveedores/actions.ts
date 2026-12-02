'use server';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { getAcceso } from '@/lib/permisos';
import { encolar } from '@/lib/sheets/cola';
import { clean } from '@/lib/sheets/parsers';
import { hashMovLibre } from '@/lib/mov-proveedor';
import { pagarLiquidacion } from '../cobros-pagos/actions';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const r2 = (n: number) => Math.round(n * 100) / 100;

export interface PagoProveedorInput {
  proveedorId: string; monto: number; fecha: string; forma: string; cheque: string; fechaPago: string; obs: string;
  /** Lo que va a cada liquidación pendiente; el resto del monto queda a cuenta. */
  imputaciones: { liquidacionId: string; monto: number }[];
}

/** Pago (total o parcial) a un proveedor: lo imputado se carga contra cada liquidación y lo que sobra queda "a cuenta".
 *  Cada parte es un Haber en la cuenta corriente y se copia a Cta Cte Proveedores de la planilla de Diego. */
export async function pagarProveedor(p: PagoProveedorInput): Promise<{ error: string | null; aviso?: string | null; mensaje?: string }> {
  const a = await getAcceso();
  if (!a?.puedeEscribir('proveedores')) return { error: 'No tenés permiso para cargar pagos a proveedores.' };
  if (!UUID.test(p.proveedorId) || !ISO.test(p.fecha) || (p.fechaPago && !ISO.test(p.fechaPago))) return { error: 'Datos inválidos.' };
  const monto = r2(p.monto);
  if (!(monto > 0)) return { error: 'El monto pagado tiene que ser mayor a cero.' };
  const imps = p.imputaciones.filter((i) => i.monto > 0).map((i) => ({ ...i, monto: r2(i.monto) }));
  if (imps.some((i) => !UUID.test(i.liquidacionId))) return { error: 'Hay una imputación inválida.' };
  const imputado = r2(imps.reduce((s, i) => s + i.monto, 0));
  if (imputado > monto + 0.005) return { error: 'Lo imputado a liquidaciones supera lo pagado.' };

  const supabase = await createClient();
  const { data: prov } = await supabase.from('proveedores').select('nombre').eq('id', p.proveedorId).maybeSingle();
  if (!prov) return { error: 'No se encontró el proveedor.' };
  const forma = clean(p.forma), esCheque = forma.toLowerCase() === 'cheque';
  const cheque = esCheque ? clean(p.cheque) : '';
  if (esCheque && !cheque) return { error: 'Poné el número de cheque.' };

  // Primero las liquidaciones: cada una valida en la base que no se pague de más.
  const hechos: string[] = [];
  const avisos = new Set<string>();
  for (const i of imps) {
    const r = await pagarLiquidacion({ liquidacionId: i.liquidacionId, monto: i.monto, fecha: p.fecha, forma, cheque, fechaPago: p.fechaPago, obs: p.obs });
    if (r.error) return { error: `${r.error}${hechos.length ? ` (ya se cargó: ${hechos.join(', ')})` : ''}` };
    if (r.aviso) avisos.add(r.aviso);
    hechos.push(`$${i.monto.toLocaleString('es-AR')} a una liquidación`);
  }

  // Lo que sobra, a cuenta: un Haber suelto.
  const resto = r2(monto - imputado);
  if (resto > 0.004) {
    const detalle = 'Pago a cuenta';
    const fechaPago = p.fechaPago || (esCheque ? '' : p.fecha);
    const obs = clean(p.obs);
    const source_hash = await hashMovLibre(supabase, { fecha: p.fecha, proveedor: prov.nombre, detalle, factura: '', debe: 0, haber: resto, forma, cheque });
    const { error } = await supabase.from('movimientos_proveedor').insert({
      proveedor_id: p.proveedorId, fecha: p.fecha, detalle, debe: 0, haber: resto, forma_pago: forma || null, nro_cheque: cheque || null,
      fecha_pago: fechaPago || null, observaciones: obs || null, source_hash, origen: 'app', creado_por: a.userId, autor: a.nombre,
    });
    if (error) return { error: `${error.message}${hechos.length ? ` (ya se cargó: ${hechos.join(', ')})` : ''}` };
    const aviso = await encolar(supabase, 'proveedor', {
      fecha: p.fecha, proveedor: prov.nombre, unidad: '', centro: '', rubro: '', subrubro: '', detalle, factura: '',
      debe: '', haber: resto, forma, cheque, obs, autor: a.nombre, fechaCobro: fechaPago,
    });
    if (aviso) avisos.add(aviso);
  }
  revalidatePath('/proveedores');
  revalidatePath('/cobros-pagos');
  const partes = [imputado > 0 && `$${imputado.toLocaleString('es-AR')} a liquidaciones`, resto > 0.004 && `$${resto.toLocaleString('es-AR')} a cuenta`].filter(Boolean);
  return { error: null, aviso: [...avisos].join(' ') || null, mensaje: `Pago a ${prov.nombre} cargado: ${partes.join(' y ')}.` };
}
