import Link from 'next/link';
import { notFound } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getAcceso } from '@/lib/permisos';
import { SinAcceso } from '@/components/sin-acceso';
import { cargarFrentes } from '../datos';
import { Ficha, type Archivo } from './ficha';

export const dynamic = 'force-dynamic';

export default async function FichaFrente({ params }: { params: Promise<{ id: string }> }) {
  const { id: crudo } = await params;
  const id = decodeURIComponent(crudo);
  const acceso = await getAcceso();
  if (!acceso?.puedeVer('frentes')) return <SinAcceso seccion="Frentes de obra" />;
  const { datos, error } = await cargarFrentes();
  if (error) return <><Link className="fr-back" href="/frentes">← Frentes de obra</Link><div className="banner err">No se pudo leer el frente: {error}</div></>;
  if (!datos.frentes.some((f) => f.id === id)) notFound();

  const supabase = await createClient();
  const { data } = await supabase.from('frente_archivos').select('id,tipo,nombre,path,notas,autor,creado').eq('frente_id', id).order('creado', { ascending: false });
  return <Ficha datos={datos} id={id} archivos={(data ?? []) as Archivo[]} puedeEscribir={acceso.puedeEscribir('frentes')} puedeCargarViaje={acceso.puedeEscribir('viajes')} />;
}
