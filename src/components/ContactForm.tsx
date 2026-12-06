import { useEffect, useId, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, Send } from "lucide-react";
import { http, HttpError } from "@/lib/http";
import { RUTA_POLITICA_DATOS, VERSION_POLITICA_DATOS } from "@/lib/legal";
import {
  formatPhone,
  normalizeEmail,
  normalizeFullName,
  normalizePhone,
  suggestEmail,
  validateEmail,
  validateFullName,
  validatePhone,
} from "@/lib/validation/checkout";

export const MOTIVOS = [
  { value: "pedido", label: "Mi pedido", pideReferencia: true },
  { value: "devoluciones", label: "Cambios o devoluciones", pideReferencia: true },
  { value: "productor", label: "Vender como productor", pideReferencia: false },
  { value: "datos", label: "Mis datos personales", pideReferencia: false },
  { value: "otro", label: "Otro tema", pideReferencia: false },
] as const;

type Motivo = (typeof MOTIVOS)[number]["value"];
type Campo = "nombre" | "email" | "telefono" | "motivo" | "referencia" | "mensaje" | "autorizo";
type Errores = Partial<Record<Campo, string>>;

const MENSAJE_MAX = 1000;
const ORDEN: Campo[] = ["nombre", "email", "telefono", "motivo", "referencia", "mensaje", "autorizo"];

function validar(f: Formulario, pideReferencia: boolean): Errores {
  const e: Errores = {};
  // Mismas reglas que el checkout (`lib/validation/checkout.ts`); el celular es opcional.
  const nombre = validateFullName(f.nombre);
  if (nombre) e.nombre = nombre;
  const email = validateEmail(f.email);
  if (email) e.email = email;
  const tel = normalizePhone(f.telefono) ? validatePhone(f.telefono) : null;
  if (tel) e.telefono = tel;
  if (!f.motivo) e.motivo = "Elige un motivo";
  if (pideReferencia && f.referencia.trim() && !/^PEDIDO-[0-9A-F]{6,32}$/i.test(f.referencia.trim()))
    e.referencia = "La referencia tiene la forma PEDIDO-XXXXXXXX";
  if (f.mensaje.trim().length < 10) e.mensaje = "Cuéntanos un poco más (mínimo 10 caracteres)";
  if (!f.autorizo) e.autorizo = "Necesitamos tu autorización para poder responderte";
  return e;
}

type Formulario = {
  nombre: string;
  email: string;
  telefono: string;
  motivo: Motivo | "";
  referencia: string;
  mensaje: string;
  autorizo: boolean;
  sitio_web: string;
};

const VACIO: Formulario = {
  nombre: "",
  email: "",
  telefono: "",
  motivo: "",
  referencia: "",
  mensaje: "",
  autorizo: false,
  sitio_web: "",
};

const inputBase =
  "w-full rounded-xl border bg-white px-3.5 py-2.5 text-[0.95rem] text-custom-black placeholder:text-custom-black/40 transition-colors focus:outline-none focus-visible:border-custom-dark-green focus-visible:ring-2 focus-visible:ring-custom-medium-green/30";

function claseInput(error?: string) {
  return `${inputBase} ${error ? "border-custom-red/70" : "border-custom-black/15 hover:border-custom-dark-green/40"}`;
}

export default function ContactForm({ motivoInicial = "" }: { motivoInicial?: string }) {
  const uid = useId();
  const id = (c: string) => `${uid}-${c}`;
  const [form, setForm] = useState<Formulario>(() => ({
    ...VACIO,
    motivo: MOTIVOS.some((m) => m.value === motivoInicial) ? (motivoInicial as Motivo) : "",
  }));
  const [errores, setErrores] = useState<Errores>({});
  const [enviando, setEnviando] = useState(false);
  const [enviado, setEnviado] = useState(false);
  const [errorServidor, setErrorServidor] = useState("");
  const exitoRef = useRef<HTMLHeadingElement>(null);

  const motivo = MOTIVOS.find((m) => m.value === form.motivo);
  const pideReferencia = !!motivo?.pideReferencia;

  useEffect(() => {
    if (enviado) exitoRef.current?.focus();
  }, [enviado]);

  function cambiar<K extends keyof Formulario>(campo: K, valor: Formulario[K]) {
    setForm((f) => ({ ...f, [campo]: valor }));
    if (errores[campo as Campo]) setErrores((e) => ({ ...e, [campo]: undefined }));
  }

  /** Valida un campo al salir de él (si tiene algo escrito), como en el checkout. */
  function revisar(campo: "nombre" | "email" | "telefono") {
    if (!form[campo].trim()) return;
    const error = validar(form, pideReferencia)[campo];
    setErrores((e) => ({ ...e, [campo]: error }));
  }

  const sugerenciaEmail = !errores.email && form.email.includes("@") ? suggestEmail(form.email) : null;

  function enfocar(campo: Campo) {
    document.getElementById(id(campo))?.focus();
  }

  async function enviar(ev: React.FormEvent) {
    ev.preventDefault();
    setErrorServidor("");
    const encontrados = validar(form, pideReferencia);
    if (Object.keys(encontrados).length) {
      setErrores(encontrados);
      enfocar(ORDEN.find((c) => encontrados[c])!);
      return;
    }
    setEnviando(true);
    try {
      await http("/api/contacto/", {
        method: "POST",
        body: JSON.stringify({
          nombre: normalizeFullName(form.nombre),
          email: normalizeEmail(form.email),
          telefono: normalizePhone(form.telefono),
          asunto: motivo?.label ?? "Contacto",
          referencia_pedido: pideReferencia ? form.referencia.trim() : "",
          mensaje: form.mensaje.trim(),
          autorizo_datos: form.autorizo,
          version_politica: VERSION_POLITICA_DATOS,
          sitio_web: form.sitio_web,
        }),
      });
      setEnviado(true);
      setForm(VACIO);
    } catch (err) {
      if (err instanceof HttpError && err.status === 429) {
        setErrorServidor("Recibimos varios mensajes seguidos desde tu conexión. Intenta de nuevo en una hora o escríbenos al correo.");
      } else if (err instanceof HttpError && err.status === 400) {
        setErrorServidor("Revisa los datos del formulario e intenta de nuevo.");
      } else {
        setErrorServidor("No pudimos enviar tu mensaje. Revisa tu conexión e intenta de nuevo, o escríbenos al correo.");
      }
    } finally {
      setEnviando(false);
    }
  }

  if (enviado) {
    return (
      <div className="flex flex-col items-start gap-4 py-6" role="status">
        <span className="flex size-12 items-center justify-center rounded-full bg-custom-light-green/25">
          <CheckCircle2 className="size-6 text-custom-dark-green" aria-hidden="true" />
        </span>
        <div>
          <h3 ref={exitoRef} tabIndex={-1} className="text-xl font-semibold text-custom-dark-green outline-none">
            Recibimos tu mensaje
          </h3>
          <p className="mt-1.5 max-w-md text-[0.95rem] leading-relaxed text-custom-black/70">
            Te respondemos al correo que nos dejaste en nuestro horario de atención. Si es sobre un
            pedido, ya tenemos tu referencia.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setEnviado(false)}
          className="rounded-xl border border-custom-dark-green/30 px-4 py-2 text-sm font-semibold text-custom-dark-green transition-colors hover:bg-custom-dark-green/5"
        >
          Enviar otro mensaje
        </button>
      </div>
    );
  }

  const MensajeError = ({ campo }: { campo: Campo }) =>
    errores[campo] ? (
      <p id={`${id(campo)}-error`} className="mt-1.5 flex items-center gap-1.5 text-xs text-custom-red">
        <AlertCircle className="size-3.5 shrink-0" aria-hidden="true" />
        {errores[campo]}
      </p>
    ) : null;

  const aria = (campo: Campo) => ({
    id: id(campo),
    "aria-invalid": !!errores[campo] || undefined,
    "aria-describedby": errores[campo] ? `${id(campo)}-error` : undefined,
  });

  return (
    <form onSubmit={enviar} noValidate className="grid gap-5">
      <div className="grid gap-5 sm:grid-cols-2">
        <div>
          <label htmlFor={id("nombre")} className="mb-1.5 block text-sm font-medium text-custom-black">Nombre</label>
          <input {...aria("nombre")} autoComplete="name" autoCapitalize="words" maxLength={80} value={form.nombre} onChange={(e) => cambiar("nombre", e.target.value)} onBlur={() => revisar("nombre")} placeholder="Nombre y apellido" className={claseInput(errores.nombre)} />
          <MensajeError campo="nombre" />
        </div>
        <div>
          <label htmlFor={id("email")} className="mb-1.5 block text-sm font-medium text-custom-black">Correo electrónico</label>
          <input {...aria("email")} type="email" inputMode="email" autoComplete="email" autoCapitalize="off" spellCheck={false} maxLength={254} value={form.email} onChange={(e) => cambiar("email", e.target.value)} onBlur={() => revisar("email")} placeholder="nombre@gmail.com" className={claseInput(errores.email)} />
          {sugerenciaEmail && (
            <p className="mt-1.5 text-xs text-custom-black/75">
              ¿Quisiste decir{" "}
              <button
                type="button"
                onClick={() => {
                  cambiar("email", sugerenciaEmail);
                  enfocar("email");
                }}
                className="rounded font-semibold text-custom-dark-green underline decoration-custom-dark-green/40 underline-offset-2 hover:decoration-custom-dark-green"
              >
                {sugerenciaEmail}
              </button>
              ?
            </p>
          )}
          <MensajeError campo="email" />
        </div>
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <div>
          <label htmlFor={id("telefono")} className="mb-1.5 block text-sm font-medium text-custom-black">
            Celular <span className="font-normal text-custom-black/55">(opcional)</span>
          </label>
          <div className="relative">
            <span aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[0.95rem] text-custom-black/55">+57</span>
            <input {...aria("telefono")} type="tel" inputMode="numeric" autoComplete="tel-national" value={formatPhone(form.telefono)} onChange={(e) => cambiar("telefono", normalizePhone(e.target.value))} onBlur={() => revisar("telefono")} placeholder="300 123 4567" className={`${claseInput(errores.telefono)} pl-12`} />
          </div>
          <MensajeError campo="telefono" />
        </div>
        <div>
          <label htmlFor={id("motivo")} className="mb-1.5 block text-sm font-medium text-custom-black">Motivo</label>
          <div className="relative">
            <select {...aria("motivo")} value={form.motivo} onChange={(e) => cambiar("motivo", e.target.value as Motivo)} className={`${claseInput(errores.motivo)} appearance-none pr-10`}>
            <option value="" disabled>Elige un motivo</option>
            {MOTIVOS.map((m) => (
              <option key={m.value} value={m.value}>{m.label}</option>
            ))}
          </select>
            <svg aria-hidden="true" viewBox="0 0 20 20" className="pointer-events-none absolute right-3.5 top-1/2 size-4 -translate-y-1/2 text-custom-dark-green" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 8l5 5 5-5" /></svg>
          </div>
          <MensajeError campo="motivo" />
        </div>
      </div>

      {pideReferencia && (
        <div>
          <label htmlFor={id("referencia")} className="mb-1.5 block text-sm font-medium text-custom-black">
            Referencia del pedido <span className="font-normal text-custom-black/55">(si la tienes)</span>
          </label>
          <input {...aria("referencia")} value={form.referencia} onChange={(e) => cambiar("referencia", e.target.value.toUpperCase())} placeholder="PEDIDO-5CC618922BCEE04F" spellCheck={false} autoCapitalize="characters" className={`${claseInput(errores.referencia)} font-mono text-sm tracking-wide`} />
          <p className="mt-1.5 text-xs text-custom-black/55">Está en el correo de confirmación y en la página que viste al pagar.</p>
          <MensajeError campo="referencia" />
        </div>
      )}

      <div>
        <div className="mb-1.5 flex items-baseline justify-between">
          <label htmlFor={id("mensaje")} className="text-sm font-medium text-custom-black">Mensaje</label>
          <span className="text-xs tabular-nums text-custom-black/50" aria-hidden="true">
            {form.mensaje.length}/{MENSAJE_MAX}
          </span>
        </div>
        <textarea {...aria("mensaje")} rows={5} maxLength={MENSAJE_MAX} value={form.mensaje} onChange={(e) => cambiar("mensaje", e.target.value)} placeholder={
            form.motivo === "productor"
              ? "Cuéntanos qué productos elaboras, en qué municipio y cómo te contactamos"
              : "Cuéntanos en qué te podemos ayudar"
          } className={`${claseInput(errores.mensaje)} resize-y`} />
        <MensajeError campo="mensaje" />
      </div>

      <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
        <label htmlFor={id("sitio_web")}>Sitio web</label>
        <input id={id("sitio_web")} tabIndex={-1} autoComplete="off" value={form.sitio_web} onChange={(e) => cambiar("sitio_web", e.target.value)} />
      </div>

      <div>
        <label htmlFor={id("autorizo")} className="flex cursor-pointer items-start gap-2.5 text-[13px] leading-snug text-custom-black/80">
          <input {...aria("autorizo")} type="checkbox" checked={form.autorizo} onChange={(e) => cambiar("autorizo", e.target.checked)} className="mt-0.5 size-4 shrink-0 cursor-pointer accent-custom-dark-green" />
          <span>
            Autorizo el tratamiento de mis datos según la{" "}
            <a href={RUTA_POLITICA_DATOS} target="_blank" rel="noopener" className="font-semibold text-custom-dark-green underline underline-offset-2">
              política de tratamiento de datos
            </a>{" "}
            para que me respondan.
          </span>
        </label>
        <MensajeError campo="autorizo" />
      </div>

      <div aria-live="polite">
        {errorServidor && (
          <div className="flex items-start gap-2 rounded-xl border border-custom-red/25 bg-custom-red/5 px-4 py-3 text-sm text-custom-red">
            <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            {errorServidor}
          </div>
        )}
      </div>

      <button
        type="submit"
        disabled={enviando}
        className="inline-flex items-center justify-center gap-2 justify-self-start rounded-xl bg-custom-dark-green px-6 py-3 text-sm font-semibold text-white shadow-[0_6px_16px_-8px_rgb(56_102_65/0.6)] transition-colors hover:bg-custom-medium-green focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-custom-dark-green disabled:cursor-wait disabled:opacity-70 max-sm:w-full"
      >
        {enviando ? (
          <>
            <span className="size-4 animate-spin rounded-full border-2 border-white border-t-transparent motion-reduce:animate-none" aria-hidden="true" />
            Enviando…
          </>
        ) : (
          <>
            <Send className="size-4" aria-hidden="true" />
            Enviar mensaje
          </>
        )}
      </button>
    </form>
  );
}
