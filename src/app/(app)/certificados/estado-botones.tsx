'use client';
import { useActionState } from 'react';
import { setEstado, publicarEnPlanilla } from './actions';
import { certNo } from '@/lib/format';
import type { EstadoVisto, EstadoBase } from '@/lib/cert-estado';

/** Aprobar, volver a pendiente y anular. Lo cobrado (parcial o total) bloquea volver atrás. */
export function EstadoBotones({ id, numero, estado, deLaPlanilla, esAdmin }: { id: string; numero: number; estado: EstadoVisto; deLaPlanilla: boolean; esAdmin: boolean }) {
  const [state, formAction, pending] = useActionState(
    async (_prev: { error: string | null; aviso?: string | null }, nuevo: EstadoBase) => setEstado(id, nuevo),
    { error: null },
  );
  function anular() {
    const extra = deLaPlanilla ? ' También se anula en la planilla (y, si estaba aprobado, se borra su Debe de Cta Cte Clientes).' : '';
    if (confirm(`¿Anular el certificado N° ${certNo(numero)}? Sus viajes quedan libres para certificar de nuevo.${extra}`)) formAction('anulado');
  }

  return (
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
      {estado === 'pendiente' && esAdmin && (
        <button type="button" className="btn sm primary" disabled={pending} onClick={() => formAction('aprobado')}>Aprobar</button>
      )}
      {/* la planilla no permite volver a pendiente: ahí se anula y se emite otro */}
      {estado === 'aprobado' && !deLaPlanilla && (
        <button type="button" className="btn sm" disabled={pending} onClick={() => formAction('pendiente')}>Volver a pendiente</button>
      )}
      {(estado === 'pendiente' || estado === 'aprobado') && (
        <button type="button" className="btn sm danger" disabled={pending} onClick={anular}>Anular</button>
      )}
      {state.error && <span className="pill bad">{state.error}</span>}
      {state.aviso && <span className="pill warn">{state.aviso}</span>}
    </div>
  );
}

/** Certificados armados en la app antes de que se publicaran solos en la planilla. */
export function PublicarBoton({ id }: { id: string }) {
  const [state, formAction, pending] = useActionState(
    async (_prev: { error: string | null; listo: boolean }): Promise<{ error: string | null; listo: boolean }> => ({ error: (await publicarEnPlanilla(id)).error, listo: true }),
    { error: null, listo: false },
  );
  function publicar() {
    if (confirm('¿Publicar este certificado en la Planilla NORMOV 2026? Toma el próximo N° de la planilla y marca sus viajes como Pendiente de aprobación. Si ya lo emitiste a mano en la planilla, no lo publiques (quedaría repetido).')) formAction();
  }
  return (
    <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
      <button type="button" className="btn sm" disabled={pending || (state.listo && !state.error)} onClick={publicar}>Publicar en la planilla</button>
      {state.error && <span className="pill bad">{state.error}</span>}
      {state.listo && !state.error && <span className="pill good">En camino: en unos minutos toma su N° de la planilla.</span>}
    </span>
  );
}
