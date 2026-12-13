import { defineMiddleware } from "astro:middleware";

const API_BASE = new URL(import.meta.env.PUBLIC_API_BASE ?? "http://localhost:8000").origin;

const VERCEL_LIVE = process.env.VERCEL_ENV === "preview" ? " https://vercel.live" : "";

const CSP = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${VERCEL_LIVE}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: https://res.cloudinary.com ${API_BASE}${VERCEL_LIVE}`,
  "font-src 'self' data:",
  `connect-src 'self' ${API_BASE}${VERCEL_LIVE}`,
  `frame-src 'none'${VERCEL_LIVE}`,
  "form-action 'self' https://checkout.wompi.co",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "object-src 'none'",
].join("; ");

const CABECERAS: Record<string, string> = {
  "Content-Security-Policy": CSP,
  "X-Frame-Options": "DENY",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
  "Cross-Origin-Opener-Policy": "same-origin",
};

export const onRequest = defineMiddleware(async (_context, next) => {
  const respuesta = await next();
  try {
    for (const [nombre, valor] of Object.entries(CABECERAS)) respuesta.headers.set(nombre, valor);
    return respuesta;
  } catch {
    // `Response.redirect()` trae cabeceras inmutables: se copia la respuesta.
    const copia = new Response(respuesta.body, respuesta);
    for (const [nombre, valor] of Object.entries(CABECERAS)) copia.headers.set(nombre, valor);
    return copia;
  }
});
