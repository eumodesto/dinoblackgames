import "server-only";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { env } from "./env";

/** Interface mínima de SQL. O checkout só usa isto, então serve para Postgres real e para o banco local. */
export type Sql = {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]>;
};

export class DbNotConfiguredError extends Error {
  constructor() {
    super("Banco de dados não configurado (defina DATABASE_URL, ou CHECKOUT_DB=local para desenvolvimento).");
    this.name = "DbNotConfiguredError";
  }
}

const g = globalThis as unknown as { __dinoSql?: Promise<Sql> };

async function connectPostgres(url: string): Promise<Sql> {
  const { default: postgres } = await import("postgres");
  const client = postgres(url, {
    prepare: false,
    max: 3,
    idle_timeout: 20,
    // O código manda JSON já em texto (JSON.stringify) para $n::jsonb. O serializador padrão do driver
    // codificaria de novo e o banco receberia uma string JSON ("[...]") em vez do array/objeto.
    types: {
      json: {
        to: 3802,
        from: [114, 3802],
        serialize: (x: unknown) => (typeof x === "string" ? x : JSON.stringify(x)),
        parse: (x: string) => JSON.parse(x),
      },
    },
  });
  await client`SELECT 1`;
  return {
    async query<T>(text: string, params: unknown[] = []) {
      // Uma consulta por conexão, de cada vez. O pooler do Supabase em modo transação (porta 6543, o certo
      // para a Vercel) trava quando o driver manda várias consultas em sequência na mesma conexão (pipeline),
      // o que acontece com consultas em paralelo (Promise.all). Sem fila: espera uma das `max` conexões livrar.
      const conn = await client.reserve();
      try {
        const rows = await conn.unsafe(text, params as never[]);
        return rows as unknown as T[];
      } finally {
        conn.release();
      }
    },
  };
}

/**
 * Banco local: Postgres em memória (PGlite) com as migrations e o seed de supabase/.
 * Só para desenvolvimento e testes. Dados somem ao reiniciar o servidor.
 */
async function connectLocal(): Promise<Sql> {
  const { PGlite } = await import("@electric-sql/pglite");
  const { pgcrypto } = await import("@electric-sql/pglite/contrib/pgcrypto");
  const db = new PGlite({ extensions: { pgcrypto } });

  const root = [
    join(process.cwd(), "..", "supabase"),
    join(process.cwd(), "supabase"),
  ].find((p) => {
    try {
      return readdirSync(p).some((f) => f === "migrations" || f === "seed.sql");
    } catch {
      return false;
    }
  });
  if (!root) throw new Error("Pasta supabase/ não encontrada (migrations + seed).");
  await db.exec(`
    create extension if not exists pgcrypto;
    create role anon nologin;
    create role authenticated nologin;
    create role service_role nologin bypassrls;
    create schema auth;
    create table auth.users (
      id uuid primary key default gen_random_uuid(), email text,
      raw_user_meta_data jsonb default '{}'::jsonb, encrypted_password text,
      email_confirmed_at timestamptz, banned_until timestamptz, last_sign_in_at timestamptz,
      created_at timestamptz default now());
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema public, auth to anon, authenticated, service_role;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
  `);
  const migrations = join(root, "migrations");
  for (const file of readdirSync(migrations).filter((f) => f.endsWith(".sql")).sort()) {
    await db.exec(readFileSync(join(migrations, file), "utf8"));
  }
  await db.exec(readFileSync(join(root, "seed.sql"), "utf8"));

  return {
    async query<T>(text: string, params: unknown[] = []) {
      const res = await db.query(text, params);
      return res.rows as T[];
    },
  };
}

async function connectWithFallback(): Promise<Sql> {
  // Só conexão direta, com o papel app_server (migration 28). O antigo atalho por REST (exec_sql com a
  // chave service_role) foi removido: executava SQL arbitrário com poder total.
  if (env.databaseUrl) return connectPostgres(env.databaseUrl);
  if (env.localDb) return connectLocal();
  throw new DbNotConfiguredError();
}

export function getSql(): Promise<Sql> {
  if (!g.__dinoSql) {
    g.__dinoSql = connectWithFallback();
    g.__dinoSql.catch(() => {
      g.__dinoSql = undefined;
    });
  }
  return g.__dinoSql;
}
