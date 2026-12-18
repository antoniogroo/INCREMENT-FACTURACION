// Supabase Edge Function "servicios": asistente con IA, portal de autofacturación y kilómetros para Carta Porte.
// La lógica (rutas y validaciones) está en handler.js; aquí se conectan Supabase, Claude y los secretos.
// Despliegue: npx supabase functions deploy servicios --no-verify-jwt --use-api
//   (--no-verify-jwt porque el portal de autofacturación es público; las rutas privadas validan la sesión aquí).
import { createClient } from "jsr:@supabase/supabase-js@2";
import Anthropic from "npm:@anthropic-ai/sdk@1.16.0";
import { manejar } from "./handler.js";

const env = Deno.env.toObject();
const anon = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, { auth: { persistSession: false } });
const admin = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const claudeCliente = env.ANTHROPIC_API_KEY ? new Anthropic({ apiKey: env.ANTHROPIC_API_KEY }) : null;
const publico = (status: number, detail: string) => Object.assign(new Error(detail), { status, publico: true });

// Claude Opus 5.5 con reintento automático en otro modelo si declina por política (fallbacks "default")
async function claude(params: Record<string, unknown>) {
  if (!claudeCliente) throw publico(503, "El asistente no está configurado (falta ANTHROPIC_API_KEY en Supabase).");
  try {
    // deno-lint-ignore no-explicit-any
    return await claudeCliente.beta.messages.create({ ...params, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" } as any);
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) throw publico(503, "El asistente no está configurado (revisa ANTHROPIC_API_KEY en Supabase).");
    if (e instanceof Anthropic.RateLimitError) throw publico(429, "Hay muchas solicitudes seguidas. Espera unos segundos e inténtalo de nuevo.");
    if (e instanceof Anthropic.BadRequestError) throw publico(422, "No se pudo procesar la solicitud. Si es un PDF, revisa que sea válido y de menos de 100 páginas.");
    if (e instanceof Anthropic.APIConnectionError) throw publico(503, "No se pudo conectar con el asistente. Inténtalo de nuevo.");
    if (e instanceof Anthropic.APIError) throw publico(502, `El asistente no respondió (${e.status}). Inténtalo de nuevo.`);
    throw e;
  }
}

const sinError = <T>({ data, error }: { data: T; error: unknown }) => { if (error) throw error; return data; };
const db = {
  portal: {
    get: async (owner: string, emisor: string) => sinError(await admin.from("folia_portales").select("codigo, nombre").eq("owner", owner).eq("emisor", emisor).maybeSingle()),
    porCodigo: async (codigo: string) => sinError(await admin.from("folia_portales").select("owner, emisor, nombre").eq("codigo", codigo).maybeSingle()),
    upsert: async (row: Record<string, unknown>) => sinError(await admin.from("folia_portales").upsert(row, { onConflict: "owner,emisor" })),
    adoptar: async (owner: string, emisor: string) => sinError(await admin.from("folia_portales").update({ emisor }).eq("owner", owner).eq("emisor", "")),
  },
  sol: {
    list: async (owner: string, emisor: string) => sinError(await admin.from("folia_solicitudes").select("id, data, creada").eq("owner", owner).eq("emisor", emisor).order("creada", { ascending: false })),
    count: async (owner: string, emisor: string) => { const { count, error } = await admin.from("folia_solicitudes").select("id", { count: "exact", head: true }).eq("owner", owner).eq("emisor", emisor); if (error) throw error; return count ?? 0; },
    existeTicket: async (owner: string, emisor: string, ticket: string) => !!sinError(await admin.from("folia_solicitudes").select("id").eq("owner", owner).eq("emisor", emisor).eq("ticket", ticket).maybeSingle()),
    adoptar: async (owner: string, emisor: string) => sinError(await admin.from("folia_solicitudes").update({ emisor }).eq("owner", owner).eq("emisor", "")),
    insert: async (row: Record<string, unknown>) => sinError(await admin.from("folia_solicitudes").insert(row)),
    del: async (owner: string, id: string) => sinError(await admin.from("folia_solicitudes").delete().eq("owner", owner).eq("id", id)),
  },
  ia: { usar: async (owner: string, dia: string) => sinError(await admin.rpc("folia_ia_usar", { p_owner: owner, p_dia: dia })) as number },
};

Deno.serve((req) => manejar(req, {
  env, fetch, db, claude,
  dormir: (ms: number) => new Promise((r) => setTimeout(r, ms)),
  async getUser(jwt: string) { const { data, error } = await anon.auth.getUser(jwt); return error ? null : data.user; },
}));
