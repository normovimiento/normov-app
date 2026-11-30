'use client';
import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/browser';
import { registrarse } from './actions';

// El botón de Google aparece solo si NEXT_PUBLIC_GOOGLE_LOGIN=1 (cuando ya esté configurado en Supabase).
const GOOGLE = process.env.NEXT_PUBLIC_GOOGLE_LOGIN === '1';
const LINK: React.CSSProperties = { background: 'none', border: 0, padding: 0, color: 'inherit', textDecoration: 'underline', cursor: 'pointer', fontSize: 13 };

export default function Login() {
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [modo, setModo] = useState<'ingresar' | 'crear'>('ingresar');
  useEffect(() => {
    // Supabase informa los errores del link en el hash (#error=...) o en nuestro ?error=enlace.
    if (new URLSearchParams(location.search).get('error') === 'enlace' || /error_code=otp_expired|error=access_denied/.test(location.hash)) setError('El link venció o se abrió en otro navegador. Pedí uno nuevo con "Olvidé mi contraseña".');
  }, []);

  async function entrarConEmail(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setCargando(true);
    const f = new FormData(e.currentTarget);
    const { error } = await createClient().auth.signInWithPassword({
      email: String(f.get('email')),
      password: String(f.get('password')),
    });
    if (error) {
      setError('Email o contraseña incorrectos.');
      setCargando(false);
      return;
    }
    window.location.href = '/operaciones';
  }

  // Crea la cuenta (queda pendiente de aprobación) y entra directo: el sistema le muestra que espera permisos.
  async function crearCuenta(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setAviso(null);
    const f = new FormData(e.currentTarget);
    const nombre = String(f.get('nombre')), email = String(f.get('email')), password = String(f.get('password'));
    if (password.length < 8) { setError('La contraseña tiene que tener al menos 8 caracteres.'); return; }
    if (password !== String(f.get('repetir'))) { setError('Las contraseñas no coinciden.'); return; }
    setCargando(true);
    const r = await registrarse({ nombre, email, password });
    if (r.error) { setError(r.error); setCargando(false); return; }
    const { error } = await createClient().auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
    if (error) {
      setModo('ingresar');
      setAviso('Cuenta creada. Ingresá con tu email y contraseña.');
      setCargando(false);
      return;
    }
    window.location.href = '/operaciones';
  }

  function cambiarModo(m: 'ingresar' | 'crear') {
    setModo(m);
    setError(null);
    setAviso(null);
  }

  // Sin SMTP propio en Supabase los mails de recuperación no son confiables: la clave la cambia un administrador
  // desde la pantalla Usuarios. (Las pantallas /auth/confirm y /nueva-clave quedan listas para cuando haya SMTP.)
  function recuperar() {
    setError(null);
    setAviso('Pedile a un administrador que te cambie la contraseña desde Usuarios → Cambiar contraseña, y después podés ingresar con la nueva.');
  }

  async function entrarConGoogle() {
    await createClient().auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: `${location.origin}/auth/callback` },
    });
  }

  return (
    <main className="center">
      <div className="card">
        <div className="wordmark">NOR <b>MOV</b></div>
        <p className="muted">Nor Movimiento · Áridos, suelo y logística · Tucumán</p>
        {modo === 'ingresar' ? (
          <form onSubmit={entrarConEmail} style={{ display: 'grid', gap: 10, textAlign: 'left' }}>
            <input type="email" name="email" placeholder="Email" autoComplete="username" required />
            <input type="password" name="password" placeholder="Contraseña" autoComplete="current-password" required />
            <button className="primary" type="submit" disabled={cargando}>{cargando ? 'Ingresando…' : 'Ingresar'}</button>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
              <button type="button" onClick={recuperar} style={LINK}>Olvidé mi contraseña</button>
              <button type="button" onClick={() => cambiarModo('crear')} style={LINK}>Crear cuenta</button>
            </div>
            {error && <div className="banner err" style={{ margin: 0 }}>{error}</div>}
            {aviso && <div className="banner" style={{ margin: 0 }}>{aviso}</div>}
          </form>
        ) : (
          <form onSubmit={crearCuenta} style={{ display: 'grid', gap: 10, textAlign: 'left' }}>
            <input type="text" name="nombre" placeholder="Nombre y apellido" autoComplete="name" required maxLength={80} />
            <input type="email" name="email" placeholder="Email" autoComplete="username" required />
            <input type="password" name="password" placeholder="Contraseña (8 caracteres o más)" autoComplete="new-password" required minLength={8} />
            <input type="password" name="repetir" placeholder="Repetir contraseña" autoComplete="new-password" required />
            <button className="primary" type="submit" disabled={cargando}>{cargando ? 'Creando cuenta…' : 'Crear cuenta'}</button>
            <p className="note" style={{ margin: 0 }}>Tu cuenta queda pendiente hasta que un administrador te asigne permisos.</p>
            <button type="button" onClick={() => cambiarModo('ingresar')} style={{ ...LINK, justifySelf: 'start' }}>Ya tengo cuenta, ingresar</button>
            {error && <div className="banner err" style={{ margin: 0 }}>{error}</div>}
          </form>
        )}
        {GOOGLE && (
          <p style={{ marginBottom: 0 }}>
            <button type="button" onClick={entrarConGoogle}>Ingresar con Google</button>
          </p>
        )}
      </div>
    </main>
  );
}
