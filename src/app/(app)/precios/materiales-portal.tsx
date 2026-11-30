'use client';
import { useState, useTransition } from 'react';
import { cambiarEnPortal } from './actions';

/** Qué materiales aparecen en el menú del portal de clientes. Lo que no está, el cliente lo pide como "Otro". */
export function MaterialesPortal({ materiales, puedeEditar }: { materiales: { id: string; nombre: string; enPortal: boolean }[]; puedeEditar: boolean }) {
  const [marcados, setMarcados] = useState(() => new Set(materiales.filter((m) => m.enPortal).map((m) => m.id)));
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function cambiar(id: string, valor: boolean) {
    setError(null);
    const antes = new Set(marcados);
    setMarcados((s) => { const n = new Set(s); if (valor) n.add(id); else n.delete(id); return n; });
    start(async () => {
      const r = await cambiarEnPortal(id, valor);
      if (r.error) { setError(r.error); setMarcados(antes); }
    });
  }

  return (
    <details className="panel" style={{ marginTop: 16 }}>
      <summary style={{ cursor: 'pointer' }}>
        <b>Materiales en el portal de clientes</b> <span className="pill">{marcados.size} visibles</span>
      </summary>
      <p className="note" style={{ marginTop: 10 }}>
        Los marcados aparecen en el menú cuando un cliente hace un pedido. Lo que no esté, lo puede pedir como &quot;Otro&quot;
        y al confirmar el pedido elegís qué material es.
      </p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 6 }} aria-busy={pending}>
        {materiales.map((m) => (
          <label key={m.id} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 14 }}>
            <input type="checkbox" checked={marcados.has(m.id)} disabled={!puedeEditar} onChange={(e) => cambiar(m.id, e.target.checked)} style={{ minHeight: 0 }} />
            {m.nombre}
          </label>
        ))}
      </div>
      {!puedeEditar && <p className="note" style={{ marginTop: 8 }}>Solo lectura: hace falta poder cargar Viajes para cambiarlo.</p>}
      {error && <div className="banner err" style={{ marginBottom: 0 }}>{error}</div>}
    </details>
  );
}
