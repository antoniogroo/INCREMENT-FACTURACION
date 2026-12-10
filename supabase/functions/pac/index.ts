// Supabase Edge Function "pac": carga del CSD en la bóveda del PAC (Facturama o Facturapi), timbrado y cancelación.
// La lógica (con todas las validaciones) está en handler.js; aquí solo se conectan Supabase y las variables secretas.
// Despliegue y secretos: docs/facturacion-real.md
import { createClient } from "jsr:@supabase/supabase-js@2";
import { manejar } from "./handler.js";
import { leerCertificado } from "../_shared/certsat.js";

const env = Deno.env.toObject();
// SUPABASE_URL, SUPABASE_ANON_KEY y SUPABASE_SERVICE_ROLE_KEY los inyecta Supabase en cada función.
const anon = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, { auth: { persistSession: false } });
const admin = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

const db = {
  csd: {
    async list(owner: string, ambiente: string) {
      const { data, error } = await admin.from("folia_csd").select("rfc, ambiente, no_certificado, vence, nombre").eq("owner", owner).eq("ambiente", ambiente);
      if (error) throw error; return data ?? [];
    },
    // ¿Otro usuario de Folia tiene cargado el CSD de este RFC? (entonces no se retira del PAC)
    async otros(owner: string, rfc: string) {
      const { count, error } = await admin.from("folia_csd").select("rfc", { count: "exact", head: true }).eq("rfc", rfc).neq("owner", owner);
      if (error) throw error; return count ?? 0;
    },
    async borrar(owner: string, rfc: string) {
      const { error } = await admin.from("folia_csd").delete().eq("owner", owner).eq("rfc", rfc);
      if (error) throw error;
    },
    async upsert(row: Record<string, unknown>) {
      const { error } = await admin.from("folia_csd").upsert({ ...row, cargado: new Date().toISOString() }, { onConflict: "owner,rfc,ambiente" });
      if (error) throw error;
    },
  },
  // Organizaciones de Facturapi por RFC. La llave Live va cifrada; esta tabla no la puede leer el navegador.
  orgs: {
    async get(proveedor: string, rfc: string) {
      const { data, error } = await admin.from("folia_pac_orgs").select("proveedor, rfc, org_id, llave_live").eq("proveedor", proveedor).eq("rfc", rfc).maybeSingle();
      if (error) throw error; return data;
    },
    async upsert(row: Record<string, unknown>) {
      const { error } = await admin.from("folia_pac_orgs").upsert({ ...row, actualizado: new Date().toISOString() }, { onConflict: "proveedor,rfc" });
      if (error) throw error;
    },
  },
  // e.firma para descarga masiva: solo metadatos (la llave vive en el PAC)
  fiel: {
    async list(owner: string) {
      const { data, error } = await admin.from("folia_fiel").select("rfc, no_certificado, vence, nombre").eq("owner", owner);
      if (error) throw error; return data ?? [];
    },
    async upsert(row: Record<string, unknown>) {
      const { error } = await admin.from("folia_fiel").upsert({ ...row, cargado: new Date().toISOString() }, { onConflict: "owner,rfc" });
      if (error) throw error;
    },
    async borrar(owner: string, rfc: string) {
      const { error } = await admin.from("folia_fiel").delete().eq("owner", owner).eq("rfc", rfc);
      if (error) throw error;
    },
  },
  timbres: {
    async insert(row: Record<string, unknown>) { const { error } = await admin.from("folia_timbres").insert(row); if (error) throw error; },
    // Timbres del usuario en un ambiente desde un instante (para el límite diario; usa el índice owner, creado)
    async contarDesde(owner: string, ambiente: string, desde: string) {
      const { count, error } = await admin.from("folia_timbres").select("pac_id", { count: "exact", head: true }).eq("owner", owner).eq("ambiente", ambiente).gte("creado", desde);
      if (error) throw error; return count ?? 0;
    },
    async get(owner: string, pacId: string) {
      const { data, error } = await admin.from("folia_timbres").select("pac_id, rfc, ambiente, estado").eq("owner", owner).eq("pac_id", pacId).maybeSingle();
      if (error) throw error; return data;
    },
    async update(owner: string, pacId: string, cambios: Record<string, unknown>) {
      const { error } = await admin.from("folia_timbres").update(cambios).eq("owner", owner).eq("pac_id", pacId); if (error) throw error;
    },
  },
};

Deno.serve((req) => manejar(req, {
  env, fetch, db, leerCertificado,
  async getUser(jwt: string) { const { data, error } = await anon.auth.getUser(jwt); return error ? null : data.user; },
}));
