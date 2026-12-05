import type { APIRoute } from "astro";
import { getSecret } from "astro:env/server";
import { z } from "zod";
import { CotizacionSchema, parseCotizacionError } from "@/api/schemas/shipping";
import {
  BuyerSchema,
  NOTES_MAX,
  normalizeAddress,
  normalizeZip,
  validateAddress,
  validateZip,
} from "@/lib/validation/checkout";

// `PUBLIC_API_BASE` la inyecta Vite en build; el fallback a `process.env` cubre el caso
// de que sólo esté definida en el runtime server-side (sin depender de @types/node).
const runtimeEnv: Record<string, string | undefined> =
  (globalThis as any)?.process?.env ?? {};

const API_BASE =
  (import.meta.env.PUBLIC_API_BASE as string | undefined) ??
  runtimeEnv.PUBLIC_API_BASE ??
  "http://localhost:8000";

const COTIZAR_TIMEOUT_MS = 12000;

/**
 * Body aceptado. **`price` y `shippingCost` no existen en el schema**: Zod descarta las
 * claves desconocidas, así que aunque el navegador las mande nunca llegan al cálculo.
 * El monto lo decide exclusivamente la cotización server-to-server.
 */
const BodySchema = z.object({
  /** Mismas reglas que el formulario (`lib/validation/checkout.ts`); sale normalizado. */
  buyer: BuyerSchema,
  shipping: z
    .object({
      country: z.string().default("CO"),
      stateId: z.number().int().optional().nullable(),
      state: z.string().default(""),
      cityId: z.coerce.number().int().positive(),
      city: z.string().default(""),
      address: z.string().default(""),
      zip: z.string().optional().nullable(),
    })
    .superRefine((s, ctx) => {
      const address = validateAddress(s.address);
      if (address) ctx.addIssue({ code: "custom", path: ["address"], message: address });
      const zip = validateZip(s.zip);
      if (zip) ctx.addIssue({ code: "custom", path: ["zip"], message: zip });
    })
    .transform((s) => ({ ...s, address: normalizeAddress(s.address), zip: normalizeZip(s.zip) })),
  items: z
    .array(
      z.object({
        id: z.coerce.number().int().positive(),
        quantity: z.coerce.number().int().positive(),
      })
    )
    .min(1),
  notes: z.string().max(NOTES_MAX).optional().nullable(),
  /**
   * Total que el cliente creía que iba a pagar. **Sólo se usa para comparar** y avisarle
   * si cambió; jamás para calcular ni firmar el monto.
   */
  expectedTotal: z.string().optional().nullable(),
  /**
   * true sólo cuando el cliente ya vio el aviso de reprecio y confirmó explícitamente.
   * Mientras sea false, esta llamada es de sólo lectura: NO debe crear un Pedido — si lo
   * hiciera, cada chequeo de reprecio dejaría un Pedido abandonado en la base, y al
   * confirmar se crearía un segundo.
   */
  confirmar: z.boolean().default(false),
});

/** Único destino permitido del formulario: aunque el backend mandara otra URL, no se usa. */
const WOMPI_CHECKOUT_URL = "https://checkout.wompi.co/p/";

/**
 * Lo que devuelve `POST /api/commerce/pedidos/crear/`. Django calcula la firma de
 * integridad con un secreto que este runtime NO conoce: Vercel no guarda ninguna
 * credencial de Wompi.
 */
const PedidoCreadoSchema = z.object({
  id_pedido: z.number(),
  referencia: z.string().min(1),
  total: z.string(),
  checkout: z.object({
    url: z.literal(WOMPI_CHECKOUT_URL),
    llave_publica: z.string().regex(/^pub_(test|prod)_/),
    referencia: z.string().min(1),
    monto_en_centavos: z.number().int().positive(),
    moneda: z.literal("COP"),
    expiracion: z.string().min(1),
    firma_integridad: z.string().regex(/^[0-9a-f]{64}$/),
  }),
});

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

export const POST: APIRoute = async ({ request }) => {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return json({ error: "Payload inválido." }, 400);
  }

  const parsed = BodySchema.safeParse(raw);
  if (!parsed.success) {
    // `fields` usa las mismas claves que el formulario (fullName, phone, address…) para
    // que el navegador pueda marcar cada campo si su validación quedó desactualizada.
    const fields: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[issue.path.length - 1] ?? "payload");
      fields[key] ??= issue.message;
    }
    return json({ error: "Revisa los datos marcados en el formulario.", fields }, 400);
  }

  const {
    buyer,
    shipping,
    items,
    notes,
    expectedTotal,
    confirmar,
  } = parsed.data;

  // No es un secreto, pero se lee en runtime (`getSecret`) para poder cambiarlo sin
  // rebuild. Sin la variable, la página de respuesta de este mismo dominio.
  const REDIRECT_URL =
    getSecret("WOMPI_REDIRECT_URL") || new URL("/checkout/response", request.url).toString();

  /* --------- Re-cotización server-to-server: la única fuente del monto --------- */

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), COTIZAR_TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/api/envios/cotizar/`, {
      method: "POST",
      headers: { "content-type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        id_municipio_destino: shipping.cityId,
        items: items.map((it) => ({ id_producto: it.id, cantidad: it.quantity })),
      }),
      signal: controller.signal,
    });
  } catch {
    // Timeout o red caída. JAMÁS se cae de vuelta al monto del cliente.
    return json({ error: "No pudimos confirmar el costo de envío. Intenta de nuevo." }, 502);
  } finally {
    clearTimeout(timeout);
  }

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    let body: unknown = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = text;
    }
    if (res.status === 422) {
      const negocio = parseCotizacionError(body);
      return json(
        {
          error: negocio?.detail ?? "No podemos despachar este pedido al destino elegido.",
          code: negocio?.code ?? "cotizacion_invalida",
        },
        409
      );
    }
    return json({ error: "No pudimos confirmar el costo de envío. Intenta de nuevo." }, 502);
  }

  const quoteParsed = CotizacionSchema.safeParse(await res.json().catch(() => null));
  if (!quoteParsed.success) {
    return json({ error: "No pudimos confirmar el costo de envío. Intenta de nuevo." }, 502);
  }
  const quote = quoteParsed.data;

  /** Sólo para detectar un reprecio. El monto que se cobra lo firma Django (en centavos). */
  const amount = quote.totales.total;

  const ofrecido = expectedTotal != null ? Number(expectedTotal) : null;
  const repriced =
    ofrecido != null && Number.isFinite(ofrecido)
      ? Math.abs(ofrecido - Number(amount)) > 0.005
      : false;

  // El precio cambió y el cliente todavía no confirmó ese nuevo precio: se corta ACÁ,
  // antes de crear nada. Si se creara el Pedido en este punto, cada reprecio dejaría un
  // Pedido abandonado y la confirmación posterior crearía un segundo.
  if (repriced && !confirmar) {
    return json({ quote, repriced });
  }

  /* --------- Crear el Pedido pendiente: la única fuente del referenceCode --------- */
  // Nunca se confía en `referenceCode` que mande el cliente (podría casar con el pedido
  // de otra persona): siempre se usa la referencia real del pedido recién creado.
  let orderRes: Response;
  try {
    orderRes = await fetch(`${API_BASE}/api/commerce/pedidos/crear/`, {
      method: "POST",
      headers: { "content-type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        comprador: {
          nombre: buyer.fullName,
          email: buyer.email,
          telefono: buyer.phone,
          tipo_documento: buyer.docType,
          documento: buyer.docNumber,
        },
        id_municipio_destino: shipping.cityId,
        items: items.map((it) => ({ id_producto: it.id, cantidad: it.quantity })),
        notas: notes ?? "",
      }),
      signal: controller.signal,
    });
  } catch {
    return json({ error: "No pudimos registrar el pedido. Intenta de nuevo." }, 502);
  }

  if (!orderRes.ok) {
    const text = await orderRes.text().catch(() => "");
    let body: unknown = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = text;
    }
    if (orderRes.status === 422) {
      const negocio = parseCotizacionError(body);
      return json(
        {
          error: negocio?.detail ?? "No podemos despachar este pedido al destino elegido.",
          code: negocio?.code ?? "cotizacion_invalida",
        },
        409
      );
    }
    if (orderRes.status === 503) {
      // Django no tiene bien configurado Wompi: no se creó ningún pedido.
      return json({ error: "Los pagos no están disponibles en este momento. Intenta más tarde." }, 503);
    }
    return json({ error: "No pudimos registrar el pedido. Intenta de nuevo." }, 502);
  }

  const orderParsed = PedidoCreadoSchema.safeParse(await orderRes.json().catch(() => null));
  if (!orderParsed.success) {
    return json({ error: "No pudimos registrar el pedido. Intenta de nuevo." }, 502);
  }
  const { checkout } = orderParsed.data;

  // Web Checkout de Wompi: formulario GET a https://checkout.wompi.co/p/
  // https://docs.wompi.co/docs/colombia/widget-checkout-web/
  const fields: Record<string, string> = {
    "public-key": checkout.llave_publica,
    currency: checkout.moneda,
    "amount-in-cents": String(checkout.monto_en_centavos),
    reference: checkout.referencia,
    "signature:integrity": checkout.firma_integridad,
    "expiration-time": checkout.expiracion,
    "redirect-url": REDIRECT_URL,

    "customer-data:email": buyer.email,
    "customer-data:full-name": buyer.fullName,
    "customer-data:phone-number": buyer.phone,
    "customer-data:phone-number-prefix": "+57",
    "customer-data:legal-id": buyer.docNumber,
    "customer-data:legal-id-type": buyer.docType,

    "shipping-address:address-line-1": shipping.address,
    "shipping-address:country": shipping.country || "CO",
    "shipping-address:region": shipping.state,
    "shipping-address:city": shipping.city,
    "shipping-address:phone-number": buyer.phone,
    "shipping-address:name": buyer.fullName,
  };
  if (shipping.zip) fields["shipping-address:postal-code"] = shipping.zip;

  return json({ action: WOMPI_CHECKOUT_URL, method: "GET", fields, quote, repriced });
};
