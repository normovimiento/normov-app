import type { Metadata } from 'next';
import Link from 'next/link';
import { EMPRESA } from '@/lib/empresa';
import './home.css';

export const metadata: Metadata = {
  title: `${EMPRESA.nombre} · ${EMPRESA.razonSocial}`,
  description: EMPRESA.bajada,
};

const SERVICIOS = [
  {
    t: 'Movimiento de suelo',
    d: 'Excavación, desmonte, nivelación y relleno con máquinas propias: excavadoras, retroexcavadoras y palas cargadoras.',
    icono: (
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 17h11v3H3zM4 17v-3h6l2 3" /><path d="M12 14l3-7 5 2-2 5" /><path d="M18 14l2 3h-4" /><circle cx="5.5" cy="20" r="1" /><circle cx="11.5" cy="20" r="1" /></svg>
    ),
  },
  {
    t: 'Transporte de materiales',
    d: 'Flota de camiones volcadores para llevar áridos, tierra y escombro de un punto a otro de la obra o fuera de ella.',
    icono: (
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 7h11v9H2zM13 10h4l4 4v2h-8z" /><circle cx="6" cy="18" r="2" /><circle cx="17" cy="18" r="2" /></svg>
    ),
  },
  {
    t: 'Provisión de áridos',
    d: 'Arena, ripio, piedra y tierra para relleno, entregados en tu obra en la cantidad y fecha que necesitás.',
    icono: (
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 19l6-9 4 5 3-3 7 7z" /><circle cx="17" cy="6" r="2" /></svg>
    ),
  },
];

const PASOS = [
  { t: 'Nos pedís', d: 'Nos decís qué trabajo o material necesitás, cuánto y para cuándo.' },
  { t: 'Planificamos', d: 'Asignamos máquinas y camiones del día según tu fecha de entrega.' },
  { t: 'Ejecutamos', d: 'Cada viaje y cada jornada de máquina queda registrada con su remito.' },
  { t: 'Certificamos', d: 'Cerramos el período con un certificado claro de lo realizado.' },
];

const VENTAJAS = [
  { t: 'Equipos propios', d: 'Máquinas de movimiento de suelo y camiones con capacidad conocida: sabemos cuánto rinde cada jornada y cuánto lleva cada viaje.' },
  { t: 'Seguimiento de tu pedido', d: 'Controlamos cuánto se entregó y cuánto falta de cada material o trabajo.' },
  { t: 'Remitos y certificados', d: 'Todo respaldado, sin planillas sueltas ni diferencias al cierre.' },
];

export default function Home() {
  const wa = EMPRESA.whatsapp && `https://wa.me/${EMPRESA.whatsapp.replace(/\D/g, '')}?text=${encodeURIComponent('Hola, quería consultar por un trabajo o pedido de material.')}`;
  const hayContacto = !!(wa || EMPRESA.email || EMPRESA.telefono || EMPRESA.zona);

  return (
    <div className="lp">
      <header className="lp-top">
        <span className="lp-logo">{EMPRESA.nombre}</span>
        <nav aria-label="Principal">
          <a href="#servicios">Servicios</a>
          <a href="#como">Cómo trabajamos</a>
          {hayContacto && <a href="#contacto">Contacto</a>}
          <Link className="lp-acceso" href="/login">Acceso del personal</Link>
        </nav>
      </header>

      <main>
        <section className="lp-hero">
          <div className="lp-hero-bg" aria-hidden="true" />
          <div className="lp-hero-in">
            <p className="lp-eyebrow">{EMPRESA.razonSocial}</p>
            <h1>Movemos tierra y materiales para tu obra.</h1>
            <p className="lp-lede">{EMPRESA.bajada}</p>
            <div className="lp-cta">
              {wa ? <a className="lp-btn" href={wa} target="_blank" rel="noopener noreferrer">Pedir por WhatsApp</a>
                : hayContacto ? <a className="lp-btn" href="#contacto">Contactanos</a>
                : <a className="lp-btn" href="#servicios">Ver servicios</a>}
              <a className="lp-btn ghost" href="#como">Cómo trabajamos</a>
            </div>
            <ul className="lp-tags" aria-label="Equipos">
              <li>Excavadoras</li><li>Retroexcavadoras</li><li>Palas cargadoras</li><li>Camiones volcadores</li>
            </ul>
          </div>
        </section>

        <section className="lp-sec" id="servicios">
          <p className="lp-kicker">Servicios</p>
          <h2>Todo lo que tu obra necesita para arrancar</h2>
          <div className="lp-serv">
            {SERVICIOS.map((s) => (
              <article key={s.t} className="lp-card lp-card-serv">
                <span className="lp-ico">{s.icono}</span>
                <h3>{s.t}</h3>
                <p>{s.d}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="lp-sec alt" id="como">
          <p className="lp-kicker">Proceso</p>
          <h2>Cómo trabajamos</h2>
          <ol className="lp-pasos">
            {PASOS.map((p, i) => (
              <li key={p.t}><span className="lp-n">{i + 1}</span><h3>{p.t}</h3><p>{p.d}</p></li>
            ))}
          </ol>
        </section>

        <section className="lp-sec">
          <p className="lp-kicker">Por qué elegirnos</p>
          <h2>Trabajo prolijo, de punta a punta</h2>
          <div className="lp-cards">
            {VENTAJAS.map((v) => <div key={v.t} className="lp-card"><h3>{v.t}</h3><p>{v.d}</p></div>)}
          </div>
        </section>

        {hayContacto && (
          <section className="lp-band">
            <div>
              <h2>¿Tenés una obra en marcha?</h2>
              <p>Contanos qué necesitás mover y te armamos la propuesta.</p>
            </div>
            {wa ? <a className="lp-btn light" href={wa} target="_blank" rel="noopener noreferrer">Pedir por WhatsApp</a>
              : <a className="lp-btn light" href="#contacto">Contactanos</a>}
          </section>
        )}

        {hayContacto && (
          <section className="lp-sec" id="contacto">
            <h2>Contacto</h2>
            <ul className="lp-contacto">
              {wa && <li><a href={wa} target="_blank" rel="noopener noreferrer">WhatsApp</a></li>}
              {EMPRESA.telefono && <li><a href={`tel:${EMPRESA.telefono.replace(/[^\d+]/g, '')}`}>{EMPRESA.telefono}</a></li>}
              {EMPRESA.email && <li><a href={`mailto:${EMPRESA.email}`}>{EMPRESA.email}</a></li>}
              {EMPRESA.zona && <li>{EMPRESA.zona}</li>}
            </ul>
          </section>
        )}
      </main>

      <footer className="lp-foot">
        <span>© {new Date().getFullYear()} {EMPRESA.razonSocial}</span>
        <div className="lp-foot-links">
          <a className="lp-gh" href="https://github.com/martinfort1" target="_blank" rel="noopener noreferrer" aria-label="GitHub de martinfort1">
            <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" /></svg>
            <span>martinfort1</span>
          </a>
          <Link href="/login">Acceso del personal</Link>
        </div>
      </footer>
    </div>
  );
}
