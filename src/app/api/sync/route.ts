/* Recibe el contenido de una planilla, mandado por el Apps Script instalado en Google Sheets
   (ver apps-script/), y lo sube a la base con la misma lógica que el importador manual.
   No usa la sesión del usuario: valida un secreto compartido y usa la service role key. */
import { NextResponse } from 'next/server';
import { gunzipSync } from 'node:zlib';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { importarPlanilla, importarDiego, importarCombustible, importarFrentes } from '@/lib/sheets/importar';
import type { Libro } from '@/lib/sheets/parsers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const IMPORTADORES = { planilla: importarPlanilla, diego: importarDiego, comb: importarCombustible, frentes: importarFrentes } as const;
type Archivo = keyof typeof IMPORTADORES;

function autorizado(req: Request): boolean {
  const secreto = process.env.SYNC_SECRET;
  if (!secreto) return false; // sin secreto configurado, el endpoint queda cerrado
  const header = req.headers.get('authorization') ?? '';
  return header === `Bearer ${secreto}`;
}

export async function POST(req: Request) {
  if (!autorizado(req)) return NextResponse.json({ ok: false, error: 'No autorizado.' }, { status: 401 });

  let body: { archivo?: string; sheets?: Libro };
  try {
    // Las planillas grandes llegan comprimidas (gzip): Vercel corta los pedidos de más de ~4,5 MB, y comprimido el JSON pesa una décima parte.
    body = req.headers.get('x-gzip') === '1'
      ? JSON.parse(gunzipSync(Buffer.from(await req.arrayBuffer())).toString('utf8'))
      : await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: 'Body inválido: se esperaba JSON.' }, { status: 400 });
  }

  const archivo = body.archivo as Archivo;
  if (!archivo || !(archivo in IMPORTADORES)) {
    return NextResponse.json({ ok: false, error: `"archivo" debe ser uno de: ${Object.keys(IMPORTADORES).join(', ')}.` }, { status: 400 });
  }
  if (!body.sheets || typeof body.sheets !== 'object' || !Object.keys(body.sheets).length) {
    return NextResponse.json({ ok: false, error: 'Faltan las hojas ("sheets") a importar.' }, { status: 400 });
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return NextResponse.json({ ok: false, error: 'El servidor no tiene configurada la conexión a Supabase.' }, { status: 500 });
  const db = createClient(url, key, { auth: { persistSession: false } });

  try {
    const resumen = await IMPORTADORES[archivo](body.sheets, db);
    await registrar(db, archivo, true, resumen, null);
    return NextResponse.json({ ok: true, archivo, resumen });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error(`[sync:${archivo}]`, msg);
    await registrar(db, archivo, false, null, msg);
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}

/** Deja registro en sync_log para poder ver el estado del sync desde la app (pantalla "Sistema"). */
async function registrar(db: SupabaseClient, archivo: string, ok: boolean, resumen: string | null, error: string | null) {
  try {
    await db.from('sync_log').insert({ archivo, ok, resumen, error });
  } catch (e) {
    console.error('[sync_log]', e); // no hacemos fallar el sync por esto
  }
}
