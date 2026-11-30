/** Lo que ve una cuenta que todavía no tiene permisos: recién creada (pendiente de aprobación) o desactivada. */
export function CuentaPendiente({ email, nombre }: { email: string; nombre: string }) {
  return (
    <main className="wrap" style={{ maxWidth: 560 }}>
      <h1>Cuenta pendiente de aprobación</h1>
      <div className="panel">
        <p style={{ marginTop: 0 }}>
          Hola{nombre && nombre !== email ? `, ${nombre}` : ''}. Tu cuenta (<strong>{email}</strong>) ya está creada, pero
          todavía no tiene permisos.
        </p>
        <p>
          Un administrador tiene que habilitarte las secciones que vas a usar (solo ver, o ver y cargar). Avisale que ya
          creaste la cuenta: la va a encontrar en <strong>Usuarios → Pendientes de aprobación</strong>.
        </p>
        <p className="note">Cuando te habiliten, tocá &quot;Volver a revisar&quot; o entrá de nuevo.</p>
        <div className="row" style={{ marginTop: 12 }}>
          <form action="/operaciones" method="get"><button type="submit" className="primary">Volver a revisar</button></form>
          <form action="/nueva-clave" method="get"><button type="submit">Cambiar mi contraseña</button></form>
        </div>
      </div>
    </main>
  );
}
