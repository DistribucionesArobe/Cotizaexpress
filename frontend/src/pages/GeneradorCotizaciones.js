import { evento } from '@/lib/evento';
import { useState, useRef } from 'react';
import { Helmet } from 'react-helmet-async';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Link } from 'react-router-dom';
import { trackGoogleAdsConversion } from '../lib/googleAdsConversions';

const fmt = (n) => (isNaN(n) ? '$0.00' : n.toLocaleString('es-MX', { style: 'currency', currency: 'MXN' }));
const hoy = () => new Date().toLocaleDateString('es-MX', { day: '2-digit', month: 'long', year: 'numeric' });
const genFolio = () => 'COT-' + Math.random().toString(36).slice(2, 8).toUpperCase();

const FAQS = [
  { q: '¿Este generador de cotizaciones es gratis?', a: 'Sí. Armas tu cotización gratis y, para descargarla en PDF, creas tu cuenta en 30 segundos: tienes 7 días ilimitados gratis, sin tarjeta.' },
  { q: '¿Qué debe llevar una cotización?', a: 'Los datos de tu negocio, los del cliente, la fecha, el detalle de productos con cantidades y precios, el subtotal, el IVA desglosado, el total y una vigencia. Este generador incluye todo eso automáticamente.' },
  { q: '¿Cómo descargo la cotización en PDF?', a: 'Haz clic en "Descargar mi cotización" y crea tu cuenta. Tu cotización pasa a tu cuenta con folio y la descargas o la mandas por WhatsApp.' },
  { q: '¿Puedo automatizar mis cotizaciones por WhatsApp?', a: 'Sí. Si haces cotizaciones todos los días, CotizaBot las genera automáticamente en tu WhatsApp: el cliente manda su lista y recibe la cotización con IVA y PDF en 3 segundos, las 24 horas.' },
];

const emptyItem = { desc: '', qty: 1, precio: '' };

// Saludos y plática del cliente ("buenas inge, me cotiza pa hoy") no son renglones de la cotización
const PLATICA = /^(hola|buen[oa]s|buen d[ií]a|qu[eé] tal|saludos|gracias|oiga|disculpe|porfa|por favor|me (cotiza|pasa|puede|regala|ayuda|manda)|cot[ií]z|urge|ocupo|es para|para (la|una) obra|le encargo|inge\b|ingeniero|maestro|jefe|amigo|lo puede|cu[aá]ndo|cu[aá]nto)/i;
const limpiarPlatica = (l) => {
  let s = (l || '').trim();
  const dos = s.indexOf(':');
  if (dos > 0 && !/\d/.test(s.slice(0, dos)) && PLATICA.test(s.slice(0, dos).trim())) s = s.slice(dos + 1).trim();
  return s;
};
const esPlatica = (l) => {
  const s = (l || '').trim().toLowerCase();
  if (!s) return true;
  if (/^(urge|lo ocupo|lo necesito|para (hoy|ma[nñ]ana)|antes de las)/.test(s)) return true;
  if (/\d/.test(s)) return false;
  return PLATICA.test(s) || /\?$/.test(s) || /\b(cotiza|cotizaci[oó]n|gracias|urge)\b/.test(s);
};

export default function GeneradorCotizaciones() {
  const [showUpsell, setShowUpsell] = useState(false);
  const [negocio, setNegocio] = useState('');
  const [telefono, setTelefono] = useState('');
  const [cliente, setCliente] = useState('');
  const [items, setItems] = useState([{ ...emptyItem }]);
  const [conIva, setConIva] = useState(true);
  const [verGanancia, setVerGanancia] = useState(false);
  const [leadEmail, setLeadEmail] = useState('');
  const [leadWa, setLeadWa] = useState('');
  const [leadEnviando, setLeadEnviando] = useState(false);
  const [leadLink, setLeadLink] = useState('');
  const [leadError, setLeadError] = useState('');
  const [limiteGen, setLimiteGen] = useState(false);
  const mandarCotizacion = async (e) => {
    e.preventDefault();
    const digitos = (leadWa || '').replace(/\D/g, '');
    if (!leadEmail && digitos.length < 10) { setLeadError('Escribe tu WhatsApp a 10 dígitos'); return; }
    setLeadError(''); setLeadEnviando(true);
    try {
      const r = await fetch('https://api.cotizaexpress.com/api/generador/lead', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: leadEmail, whatsapp: leadWa, negocio, telefono, cliente, con_iva: conIva,
          items: items.filter(it => (it.desc || '').trim()).map(it => ({ desc: it.desc, qty: it.qty, precio: it.precio })),
          fuente: new URLSearchParams(window.location.search).get('utm_source') || 'generador',
        }),
      });
      const d = await r.json();
      if (r.status === 402) { setLimiteGen(true); return; }
      if (!r.ok) throw new Error(d.detail || 'No se pudo enviar');
      setLeadLink(d.link);
      trackGoogleAdsConversion('lead');
      if (window.fbq) { try { window.fbq('track', 'Lead', { content_name: 'generador_pdf' }); } catch (err) {} }
      try { localStorage.setItem('generador_email', leadEmail); } catch (err) {}
    } catch (err) {
      setLeadError(err.message || 'No se pudo enviar');
    } finally { setLeadEnviando(false); }
  };
  // Lo capturado aquí se pasa al Cotizador después del registro
  const guardarBorrador = () => {
    try {
      const filas = items.filter(it => (it.desc || '').trim()).map(it => ({ name: it.desc.trim(), qty: it.qty || 1, price: it.precio || '', costo: it.costo || '' }));
      if (filas.length) localStorage.setItem('generador_borrador', JSON.stringify({ filas, cliente, negocio, conIva, at: Date.now() }));
    } catch (e) {}
  };
  const [folio] = useState(genFolio);

  const [iaTexto, setIaTexto] = useState('');
  const [leyendoFoto, setLeyendoFoto] = useState(false);
  const fotoRef = useRef(null);

  const EJEMPLO_LISTA = '3 cubetas vinilica blanca 19L\n1 cubeta sellador 19L\n85 m2 mano de obra pintura\n1 cinta, plastico y lija';

  const parseLista = (texto) => {
    const crudas = [];
    (texto || '').split('\n').forEach(l => {
      l = limpiarPlatica(l.replace(/`/g, ''));
      if (!l || esPlatica(l)) return;
      if ((l.match(/,/g) || []).length >= 2 || (l.match(/;/g) || []).length >= 2) {
        l.split(/[,;]/).forEach(p2 => { const q = limpiarPlatica(p2); if (q.length > 2 && !esPlatica(q)) crudas.push(q); });
      } else crudas.push(l);
    });
    return crudas.slice(0, 40).map(l => {
      const m = l.match(/^(\d+(?:[.,]\d+)?)\s*(?:x|\*)?\s+(.{2,})$/i);
      return m ? { desc: m[2].trim(), qty: m[1], precio: '' } : { desc: l, qty: 1, precio: '' };
    });
  };

  const llenarTabla = (texto) => {
    let filas = parseLista(texto);
    if (texto === EJEMPLO_LISTA) filas = filas.map((f, k) => ({ ...f, precio: ['1890', '1150', '45', '350'][k] || '' }));
    if (filas.length === 0) return;
    evento(texto === EJEMPLO_LISTA ? 'generador_ejemplo' : 'generador_lista_pegada');
    setItems(prev => [...prev.filter(r => (r.desc || '').trim()), ...filas]);
    if (window.fbq) { try { window.fbq('trackCustom', 'GeneradorIA'); } catch (e) {} }
    document.getElementById('herramienta')?.scrollIntoView({ behavior: 'smooth' });
  };

  const subirFotoGen = async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    setLeyendoFoto(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const r = await fetch('https://api.cotizaexpress.com/api/generador/imagen', { method: 'POST', body: fd });
      const data = await r.json();
      if (!r.ok) throw new Error(data.detail || 'No pude leer la imagen');
      llenarTabla(data.texto);
    } catch (err) {
      alert(err.message || 'No pude leer la imagen, intenta con una foto más clara');
    } finally { setLeyendoFoto(false); }
  };

  const setItem = (i, field, value) => {
    const next = items.slice();
    next[i] = { ...next[i], [field]: value };
    setItems(next);
  };
  const addItem = () => setItems([...items, { ...emptyItem }]);
  const removeItem = (i) => setItems(items.length > 1 ? items.filter((_, j) => j !== i) : items);

  const lineas = items
    .map(it => ({ ...it, qtyN: parseFloat(it.qty) || 0, precioN: parseFloat(it.precio) || 0 }))
    .map(it => ({ ...it, importe: it.qtyN * it.precioN }));
  const subtotal = lineas.reduce((s, it) => s + it.importe, 0);
  const iva = conIva ? subtotal * 0.16 : 0;
  const total = subtotal + iva;
  const costoGen = items.reduce((c, it) => c + (parseFloat(it.costo) || 0) * (parseFloat(it.qty) || 0), 0);
  const gananciaGen = subtotal - costoGen;
  const margenGen = subtotal > 0 ? (gananciaGen / subtotal) * 100 : 0;

  const faqJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: FAQS.map(f => ({
      '@type': 'Question', name: f.q,
      acceptedAnswer: { '@type': 'Answer', text: f.a },
    })),
  };
  const appJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    name: 'Generador de Cotizaciones Gratis',
    url: 'https://cotizaexpress.com/generador-de-cotizaciones',
    applicationCategory: 'BusinessApplication',
    operatingSystem: 'Web',
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'MXN' },
  };

  return (
    <div className="min-h-screen bg-slate-50">
      <Helmet>
        <title>Cotizador en Línea Gratis: Haz tu Cotización con IVA en 2 Minutos | CotizaExpress</title>
        <meta name="description" content="Cotizador en línea gratis: pega la lista de tu cliente o captura como en Excel y sale tu cotización con IVA al 16%, folio y total. Desde el celular, sin instalar nada." />
        <link rel="canonical" href="https://cotizaexpress.com/generador-de-cotizaciones" />
        <meta property="og:title" content="Cotizador en línea gratis con IVA" />
        <meta property="og:description" content="Crea una cotización profesional con IVA y descárgala en PDF. 7 días gratis, sin tarjeta." />
        <meta property="og:url" content="https://cotizaexpress.com/generador-de-cotizaciones" />
        <script type="application/ld+json">{JSON.stringify(faqJsonLd)}</script>
        <script type="application/ld+json">{JSON.stringify(appJsonLd)}</script>
        <style>{`
          @media print {
            body * { visibility: hidden; }
            #cotizacion-preview, #cotizacion-preview * { visibility: visible; }
            #cotizacion-preview { position: absolute; left: 0; top: 0; width: 100%; box-shadow: none !important; border: none !important; }
          }
        `}</style>
      </Helmet>

      <nav className="sticky top-0 z-50 bg-white/95 backdrop-blur-sm border-b border-slate-200 print:hidden">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex justify-between items-center h-16">
            <Link to="/" className="flex items-center gap-3">
              <div className="w-11 h-11 bg-gradient-to-br from-emerald-500 to-teal-600 rounded-2xl flex items-center justify-center text-2xl shadow-md shadow-emerald-200 flex-shrink-0">🤖</div>
              <div className="hidden sm:block">
                <span className="text-lg font-extrabold bg-gradient-to-r from-emerald-600 to-teal-600 bg-clip-text text-transparent">CotizaBot</span>
                <span className="text-xs text-slate-500 block -mt-1">by CotizaExpress.com</span>
              </div>
            </Link>
            <div className="flex items-center gap-4">
              <Link to="/calculadora-iva" className="text-slate-600 hover:text-emerald-600 font-medium hidden md:block">Calculadora de IVA</Link>
              <Link to="/blog" className="text-slate-600 hover:text-emerald-600 font-medium hidden md:block">Blog</Link>
              <Link to="/registro"><Button className="bg-emerald-600 hover:bg-emerald-700">Comenzar</Button></Link>
            </div>
          </div>
        </div>
      </nav>

      {/* Franja de oferta (coincide con los anuncios de Google) */}
      <a href="/registro?utm_source=generador_franja" className="print:hidden block bg-amber-400 hover:bg-amber-300 text-slate-900 text-center text-sm sm:text-base font-semibold px-4 py-2">
        🎁 ¿Cotizas seguido? <strong>Prueba 7 días ilimitado gratis</strong> · después primer mes a $99, sin cargos automáticos →
      </a>

      {/* Hero: la herramienta arriba, sin bajar ni llenar datos primero */}
      <section className="print:hidden bg-gradient-to-br from-emerald-600 via-teal-600 to-emerald-700 text-white">
        <div className="max-w-3xl mx-auto px-4 py-8 sm:py-12 text-center">
          <p className="text-sm font-bold uppercase tracking-wide text-emerald-100 mb-2">Cotizador en línea gratis</p>
          <h1 className="text-3xl sm:text-5xl font-extrabold mb-3 leading-tight">
            Pega la lista de tu cliente y sale tu <span className="text-yellow-300">cotización</span>
          </h1>
          <p className="text-emerald-50 text-base sm:text-lg mb-5">Con IVA, folio y PDF para WhatsApp. Tú solo pones los precios.</p>
          <div className="bg-white rounded-2xl p-4 shadow-2xl text-left">
            <textarea
              value={iaTexto}
              onChange={e => setIaTexto(e.target.value)}
              rows={4}
              placeholder={'Pega aquí la lista tal como te la mandaron:\n10 cemento gris\n5 varilla 3/8\n85 m2 mano de obra pintura'}
              className="w-full px-4 py-3 border-2 border-emerald-200 rounded-xl focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 text-base text-slate-900"
            />
            <div className="flex flex-col sm:flex-row gap-2 mt-3">
              <Button onClick={() => llenarTabla(iaTexto.trim() ? iaTexto : EJEMPLO_LISTA)} disabled={leyendoFoto} size="lg" className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-lg font-bold py-6">
                {iaTexto.trim() ? '✨ Armar mi cotización' : '✨ Probar con un ejemplo'}
              </Button>
              <Button type="button" variant="outline" onClick={() => fotoRef.current && fotoRef.current.click()} disabled={leyendoFoto} size="lg" className="border-emerald-300 text-emerald-700 hover:bg-emerald-50 bg-white py-6">
                {leyendoFoto ? '📷 Leyendo...' : '📷 Subir foto o screenshot'}
              </Button>
              <input ref={fotoRef} type="file" accept="image/*" onChange={subirFotoGen} className="hidden" />
            </div>
            <a href="#herramienta" className="block text-center text-sm text-slate-500 underline mt-3">O captúrala a mano como en Excel ↓</a>
          </div>
          <div className="flex flex-wrap justify-center gap-x-5 gap-y-1 mt-5 text-sm text-emerald-100">
            <span>✅ Sin registrarte para armarla</span>
            <span>✅ IVA 16% automático</span>
            <span>💰 Revisa cuánto te queda</span>
          </div>
        </div>
      </section>

      {leyendoFoto && (
        <div className="print:hidden fixed inset-0 z-[60] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl shadow-2xl px-8 py-10 text-center max-w-sm w-full">
            <div className="text-6xl animate-bounce mb-4">📷</div>
            <p className="text-xl font-bold text-slate-900 mb-1">Leyendo tu imagen...</p>
            <p className="text-sm text-slate-500">La IA está convirtiendo tu foto en renglones. Unos segunditos ⏳</p>
          </div>
        </div>
      )}

      {showUpsell && (
        <div className="print:hidden fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center p-4" onClick={() => setShowUpsell(false)}>
          <div className="bg-white rounded-3xl p-7 max-w-md w-full text-center" onClick={(e) => e.stopPropagation()}>
            <p className="text-4xl mb-2">🎉</p>
            <p className="text-2xl font-extrabold text-slate-900 mb-2">¡Tu cotización está lista!</p>
            <p className="text-slate-600 mb-4">
              Crea tu cuenta para <strong>descargarla en PDF</strong> y mandarla por WhatsApp. Toma 30 segundos.
            </p>
            <ul className="text-left text-sm text-slate-700 space-y-1.5 mb-5 bg-emerald-50 border border-emerald-200 rounded-2xl p-4">
              <li>✅ Tu PDF con <strong>folio y tu logo</strong>, listo para el cliente</li>
              <li>✅ Queda <strong>guardada</strong>: la reutilizas con otro cliente</li>
              <li>✅ La próxima, pega la lista o una foto y <strong>se llena sola</strong></li>
              <li>🎁 <strong>7 días ilimitado gratis</strong>, sin tarjeta</li>
            </ul>
            <a href="/registro?utm_source=generador_pdf" onClick={() => { guardarBorrador(); evento('generador_a_registro'); }}>
              <Button size="lg" className="w-full bg-emerald-600 hover:bg-emerald-700 font-bold py-6 text-base">Crear mi cuenta y descargar mi PDF →</Button>
            </a>
            <a href="/login?next=/cotizador" onClick={() => guardarBorrador()} className="block text-sm text-slate-500 underline mt-3">¿Ya tienes cuenta? Entra y descárgala</a>
          </div>
        </div>
      )}

      <main id="herramienta" className="max-w-5xl mx-auto px-4 py-12">
        <div className="print:hidden text-center mb-8">
          <p className="text-sm font-bold text-emerald-700 uppercase tracking-wide">Revisa tus renglones, pon tus precios y descárgala 👉</p>
        </div>

        <div className="grid lg:grid-cols-2 gap-8">
          {/* Formulario */}
          <div className="print:hidden">
            <Card className="shadow-xl border-2 border-emerald-100 rounded-2xl">
              <CardContent className="pt-6 space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-sm font-medium text-slate-700 block mb-1">Tu negocio</label>
                    <Input value={negocio} onChange={e => setNegocio(e.target.value)} placeholder="Ferretería El Martillo" />
                  </div>
                  <div>
                    <label className="text-sm font-medium text-slate-700 block mb-1">Teléfono</label>
                    <Input value={telefono} onChange={e => setTelefono(e.target.value)} placeholder="834 123 4567" />
                  </div>
                </div>
                <div>
                  <label className="text-sm font-medium text-slate-700 block mb-1">Cliente</label>
                  <Input value={cliente} onChange={e => setCliente(e.target.value)} placeholder="Nombre del cliente o empresa" />
                </div>

                <div>
                  <label className="text-sm font-medium text-slate-700 block mb-2">Productos / servicios</label>
                  <div className="space-y-2">
                    {items.map((it, i) => (
                      <div key={i} className="flex gap-2 items-center">
                        <Input className="flex-1" value={it.desc} onChange={e => setItem(i, 'desc', e.target.value)} placeholder="Descripción" />
                        <Input className="w-16" type="number" min="0" value={it.qty} onChange={e => setItem(i, 'qty', e.target.value)} placeholder="Cant" />
                        <Input className="w-24" type="number" min="0" value={it.precio} onChange={e => setItem(i, 'precio', e.target.value)} placeholder="Precio" />
                        {verGanancia && <Input className="w-24 bg-violet-50 border-violet-200" type="number" min="0" value={it.costo || ''} onChange={e => setItem(i, 'costo', e.target.value)} placeholder="Tu costo" />}
                        <button type="button" onClick={() => removeItem(i)} className="text-slate-400 hover:text-red-500 px-1 text-lg">×</button>
                      </div>
                    ))}
                  </div>
                  <button type="button" onClick={addItem} className="mt-2 text-sm text-emerald-600 font-medium hover:text-emerald-700">+ Agregar renglón</button>
                </div>

                <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                  <input type="checkbox" checked={conIva} onChange={e => setConIva(e.target.checked)} className="w-4 h-4 accent-emerald-600" />
                  Agregar IVA (16%)
                </label>

                <button type="button" onClick={() => setVerGanancia(!verGanancia)} className={`w-full text-sm font-semibold rounded-xl px-4 py-2.5 border ${verGanancia ? 'bg-violet-600 text-white border-violet-600' : 'bg-violet-50 text-violet-700 border-violet-200 hover:bg-violet-100'}`}>
                  💰 ¿Cuánto me queda? {verGanancia ? '(activo)' : '— pon tu costo y revisa tu ganancia'}
                </button>
                {verGanancia && (
                  <div className="bg-violet-50 border border-violet-200 rounded-xl px-4 py-3 text-sm">
                    <p className="text-xs text-violet-500 mb-1">🔒 Solo tú lo ves — no sale en la cotización. Sobre la venta sin IVA ({fmt(subtotal)}).</p>
                    <div className="flex justify-between text-violet-700"><span>Te cuesta:</span><span>{fmt(costoGen)}</span></div>
                    <div className={`flex justify-between font-bold ${gananciaGen >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>
                      <span>{gananciaGen >= 0 ? '💰 Ganancia estimada:' : '⚠️ Pérdida estimada:'}</span>
                      <span>{fmt(Math.abs(gananciaGen))} ({margenGen.toFixed(1)}%)</span>
                    </div>
                    {gananciaGen >= 0 && margenGen < 20 && costoGen > 0 && <p className="text-[11px] text-amber-700 mt-1">⚠️ Abajo del 20% — ¿contaste preparación, transporte, desperdicio y segunda visita?</p>}
                  </div>
                )}

                <Button onClick={() => { guardarBorrador(); setShowUpsell(true); evento('generador_descargar_click'); if (window.fbq) { try { window.fbq('track', 'Lead'); } catch (e) {} } }} className="w-full bg-emerald-600 hover:bg-emerald-700 text-lg py-6">
                  📄 Descargar mi cotización
                </Button>
              </CardContent>
            </Card>

            <div className="mt-6 bg-gradient-to-r from-emerald-600 to-teal-600 rounded-2xl p-6 text-center">
              <p className="text-white font-bold mb-1">¿Cotizas varias veces al día?</p>
              <p className="text-emerald-100 text-sm mb-4">Con tu cuenta, tu lista de precios queda guardada: pegas el pedido del cliente y la cotización sale con tus precios en segundos. Tú la revisas y la mandas con tu nombre.</p>
              <a href="/registro?plan=cotizador&utm_source=generador_box">
                <Button className="bg-white text-emerald-700 hover:bg-emerald-50">Probarlo 7 días gratis</Button>
              </a>
            </div>
          </div>

          {/* Vista previa */}
          <div>
            <p className="text-xs font-semibold text-slate-400 uppercase tracking-wide mb-2 print:hidden">Vista previa</p>
            <div id="cotizacion-preview" className="bg-white rounded-2xl shadow-2xl border border-slate-200 p-8 ring-4 ring-emerald-100/50">
              <div className="flex justify-between items-start mb-6">
                <div>
                  <h2 className="text-xl font-bold text-slate-900">{negocio || 'Nombre de tu negocio'}</h2>
                  {telefono && <p className="text-sm text-slate-500">Tel: {telefono}</p>}
                </div>
                <div className="text-right">
                  <p className="text-lg font-bold text-emerald-600">COTIZACIÓN</p>
                  <p className="text-xs text-slate-500">Folio: {folio}</p>
                  <p className="text-xs text-slate-500">{hoy()}</p>
                </div>
              </div>
              {cliente && <p className="text-sm text-slate-600 mb-4"><span className="font-semibold">Cliente:</span> {cliente}</p>}
              <table className="w-full text-sm mb-6">
                <thead>
                  <tr className="border-b-2 border-slate-200 text-left text-xs text-slate-500 uppercase">
                    <th className="py-2">Descripción</th>
                    <th className="py-2 text-center w-14">Cant.</th>
                    <th className="py-2 text-right w-24">P. Unit.</th>
                    <th className="py-2 text-right w-24">Importe</th>
                  </tr>
                </thead>
                <tbody>
                  {lineas.filter(it => it.desc || it.importe > 0).map((it, i) => (
                    <tr key={i} className="border-b border-slate-100">
                      <td className="py-2 text-slate-700">{it.desc || '—'}</td>
                      <td className="py-2 text-center text-slate-700">{it.qtyN}</td>
                      <td className="py-2 text-right text-slate-700">{fmt(it.precioN)}</td>
                      <td className="py-2 text-right font-medium text-slate-900">{fmt(it.importe)}</td>
                    </tr>
                  ))}
                  {lineas.filter(it => it.desc || it.importe > 0).length === 0 && (
                    <tr><td colSpan="4" className="py-6 text-center text-slate-400">Agrega productos para verlos aquí</td></tr>
                  )}
                </tbody>
              </table>
              <div className="flex justify-end">
                <div className="w-56 space-y-1 text-sm">
                  <div className="flex justify-between text-slate-600"><span>Subtotal:</span><span>{fmt(subtotal)}</span></div>
                  {conIva && <div className="flex justify-between text-slate-600"><span>IVA (16%):</span><span>{fmt(iva)}</span></div>}
                  <div className="flex justify-between font-bold text-slate-900 text-base border-t border-slate-200 pt-2"><span>Total:</span><span>{fmt(total)}</span></div>
                </div>
              </div>
              <p className="text-[10px] text-slate-400 mt-8 text-center">Cotización generada gratis en cotizaexpress.com · Vigencia sugerida: 15 días</p>
            </div>
          </div>
        </div>

        {/* Contenido SEO */}
        <section className="mt-16 print:hidden text-slate-500">
          <h2 className="text-2xl font-bold text-slate-700 mb-3">Cotizador en línea gratis: crea tu cotización online en 2 minutos</h2>
          <p className="text-slate-600 mb-3 max-w-3xl">Este cotizador online funciona desde el navegador de tu celular o computadora, sin instalar nada. Pega la lista que te mandó tu cliente por WhatsApp (o súbele una foto) y la tabla se llena sola; tú pones tus precios y el cotizador calcula el IVA al 16%, el subtotal y el total. Sirve para crear cotizaciones en línea de materiales, mano de obra o servicios: pintura, herrería, tablaroca, electricidad, plomería, ferretería y más.</p>
          <p className="text-slate-600 mb-8 max-w-3xl">Armar la cotización es gratis y no pide registro. Para descargarla en PDF con folio y mandarla por WhatsApp creas tu cuenta: 7 días gratis, sin tarjeta. ¿Primera vez? Lee <Link to="/blog/como-enviar-cotizacion-por-whatsapp" className="text-emerald-600 font-medium">cómo enviar una cotización por WhatsApp</Link>.</p>

          <h2 className="text-2xl font-bold text-slate-700 mb-3">Cómo hacer una cotización profesional</h2>
          <p className="text-slate-600 mb-3 max-w-3xl">Una buena cotización incluye los datos de tu negocio, los del cliente, el detalle de productos con precios, el subtotal, el IVA desglosado al 16% y el total. Este generador arma todo automáticamente: tú solo capturas los productos y descargas el PDF listo para enviar por WhatsApp o correo.</p>
          <p className="text-slate-600 mb-8 max-w-3xl">¿Necesitas desglosar o agregar IVA a un monto suelto? Usa nuestra <Link to="/calculadora-iva" className="text-emerald-600 font-medium">calculadora de IVA gratis</Link>. Y si tu negocio cotiza todos los días, <Link to="/" className="text-emerald-600 font-medium">CotizaBot</Link> lo automatiza por WhatsApp.</p>

          <h2 className="text-2xl font-bold text-slate-900 mb-6">Preguntas frecuentes</h2>
          <div className="space-y-4 max-w-3xl">
            {FAQS.map((f, i) => (
              <Card key={i}>
                <CardContent className="pt-5">
                  <h3 className="font-bold text-slate-900 mb-1">{f.q}</h3>
                  <p className="text-slate-600 text-sm">{f.a}</p>
                </CardContent>
              </Card>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
