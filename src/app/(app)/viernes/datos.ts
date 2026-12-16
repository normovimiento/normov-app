/* Junta lo de un viernes: certificados a cobrar, sueldos (Personal), deuda con canteras y lo anotado. Solo servidor. */
import { createClient } from '@/lib/supabase/server';
import { fetchAll } from '@/lib/fetch-all';
import { estadoCert, type EstadoBase } from '@/lib/cert-estado';
import { semanaDe, inicioAtrasados } from '@/lib/semana';
import { neto, saldo, sumarDias, type Liquidacion } from '@/lib/personal';
import { clave, deudaCanteras, sinPagoACantera, type CertCobrable, type ItemViernes, type Sueldo } from '@/lib/viernes';

export const ATRAS = [4, 8, 12];

export async function cargarViernes(viernes: string, atras = ATRAS[0]) {
  const db = await createClient();
  const errores: string[] = [];
  const sem = semanaDe(sumarDias(viernes, -7), viernes); // la semana trabajada: viernes anterior a jueves
  const desde = inicioAtrasados(sem, atras);

  const [items, certs, cobrado, emp, liqs, viajes, cortes, liqProv] = await Promise.all([
    db.from('viernes_items').select('id,tipo,clave,importe,hecho').eq('viernes', viernes).order('creado'),
    db.from('certificados').select('id,numero,estado,total,emision,desde,hasta,fecha_pago,clientes(razon_social)').neq('estado', 'anulado').is('fecha_pago', null).order('numero').limit(2000),
    db.from('v_cert_cobrado').select('certificado_id,cobrado').limit(5000),
    db.from('empleados').select('id,nombre,tipo,alias').order('orden').order('nombre'),
    db.from('liquidaciones').select('*').lte('viernes', viernes).order('viernes', { ascending: false }).limit(3000),
    fetchAll<{ id: string; fecha: string; cantera: string | null; costo: number; materiales: { nombre: string } | null }>((a, b) => db.from('remitos').select('id,fecha,cantera,costo,materiales(nombre)')
      .gte('fecha', desde).lte('fecha', sem.hasta).gt('costo', 0).order('fecha').order('id').range(a, b)).catch((e: Error) => { errores.push(e.message); return []; }),
    db.from('cortes_deuda').select('clave,hasta').eq('tipo', 'pago').eq('anulado', false),
    db.from('v_liquidaciones').select('proveedor,pendiente,hasta').eq('anulada', false).gt('pendiente', 0).limit(2000),
  ]);
  for (const r of [items, certs, emp, liqs]) if (r.error) errores.push(r.error.message);

  // viajes ya liquidados al proveedor o liberados con un corte de deuda: no se deben
  const liquidados = new Set<string>();
  const ids = viajes.map((v) => v.id);
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await db.from('liquidacion_items').select('remito_id').eq('activo', true).in('remito_id', ids.slice(i, i + 200));
    for (const x of data ?? []) liquidados.add(x.remito_id as string);
  }
  const liberado = (cantera: string, fecha: string) => (cortes.data ?? []).some((c) => (c.clave === null || clave(c.clave as string) === clave(cantera)) && fecha <= (c.hasta as string));
  const canteras = deudaCanteras(
    viajes.filter((v) => !sinPagoACantera(v.cantera, v.materiales?.nombre) && !liquidados.has(v.id) && !liberado(v.cantera || '(sin cantera)', v.fecha)).map((v) => ({ cantera: v.cantera, costo: Number(v.costo), fecha: v.fecha })),
    (liqProv.data ?? []).map((l) => ({ proveedor: l.proveedor as string, pendiente: Number(l.pendiente), hasta: l.hasta as string })),
    sem.desde,
  );

  const ya = new Map((cobrado.data ?? []).map((r) => [r.certificado_id as string, Number(r.cobrado)]));
  const cobrables: CertCobrable[] = (certs.data ?? []).flatMap((c) => {
    const est = estadoCert({ estado: c.estado as EstadoBase, total: Number(c.total), fecha_pago: null }, ya.get(c.id as string) ?? 0);
    const pendienteAprobacion = est.visto === 'pendiente';
    const falta = pendienteAprobacion ? Number(c.total) : est.saldo ?? 0;
    if (falta <= 0) return [];
    return [{ id: c.id as string, numero: c.numero as number, cliente: (c.clientes as unknown as { razon_social: string } | null)?.razon_social ?? '—', emision: c.emision as string, desde: c.desde as string, hasta: c.hasta as string, saldo: falta, pendienteAprobacion }];
  });

  const todas = ((liqs.data ?? []) as Liquidacion[]).map((l) => ({ ...l, total: Number(l.total), adelanto_desc: Number(l.adelanto_desc), pagado: Number(l.pagado) }));
  const sueldos: Sueldo[] = ((emp.data ?? []) as { id: string; nombre: string; tipo: string; alias: string | null }[]).flatMap((e) => {
    const suyas = todas.filter((l) => l.empleado_id === e.id);
    const esta = suyas.find((l) => l.viernes === viernes);
    const atrasado = suyas.filter((l) => l.viernes < viernes).reduce((s, l) => s + saldo(l), 0);
    const semana = esta ? saldo(esta) : 0;
    if (!atrasado && !(esta && neto(esta) > 0)) return [];
    return [{ nombre: e.nombre, tipo: e.tipo, alias: e.alias, semana, atrasado, controlado: esta ? !!esta.controlado : true }];
  });

  return {
    items: ((items.data ?? []) as ItemViernes[]).map((i) => ({ ...i, importe: Number(i.importe) })),
    cobrables, canteras, sueldos, desde: sem.desde, hasta: sem.hasta,
    sinCargar: !todas.some((l) => l.viernes === viernes),
    error: errores[0] ?? null,
  };
}
