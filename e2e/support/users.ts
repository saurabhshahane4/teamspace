import { execFileSync } from "node:child_process";
import { SEED_PASSWORD } from "./auth";

// Users made for one test, written straight into the local stack's database the way the seed
// creates them (plan §5 risk: seed users are never changed). Local development credentials only.

export const ACME = "b0000000-0000-4000-8000-000000000001";

const databaseUrl = () =>
  process.env.E2E_DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";

/** Runs SQL against the local stack. Values come from the tests themselves, never from users. */
export function sql(statement: string) {
  execFileSync("psql", [databaseUrl(), "-v", "ON_ERROR_STOP=1", "-c", statement]);
}

/** A name with a per-test random suffix (plan §5 risk: no collisions across workers or reruns). */
export const unique = (prefix: string) => `${prefix}${crypto.randomUUID().slice(0, 8)}`;

export interface TestUser {
  id: string;
  name: string;
  email: string;
}

/**
 * A confirmed user with the seed password. With `workspaceId`, they're a member of it (in no
 * channel) and it's their last workspace; without, they belong to no workspace (AC-04).
 */
export function createUser(prefix: string, workspaceId?: string): TestUser {
  const id = crypto.randomUUID();
  const name = unique(prefix);
  const email = `${name.toLowerCase()}@example.test`;
  const last = workspaceId ? `'${workspaceId}'` : "null";
  sql(`
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, email_change, email_change_token_new, recovery_token)
    values ('00000000-0000-0000-0000-000000000000', '${id}', 'authenticated', 'authenticated',
      '${email}', extensions.crypt('${SEED_PASSWORD}', extensions.gen_salt('bf')), now(),
      '{"provider": "email", "providers": ["email"]}', jsonb_build_object('display_name', '${name}'),
      now(), now(), '', '', '', '');
    insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    values (gen_random_uuid(), '${id}', '${id}',
      jsonb_build_object('sub', '${id}', 'email', '${email}', 'email_verified', true),
      'email', now(), now(), now());
    insert into public.profile (id, display_name, avatar_color, last_workspace_id)
    values ('${id}', '${name}', 3, ${last});
    ${
      workspaceId
        ? `insert into public.workspace_member (workspace_id, user_id, role) values ('${workspaceId}', '${id}', 'member');`
        : ""
    }`);
  return { id, name, email };
}

/** A workspace the user is a member of, without making it their last one; returns its id. */
export function addWorkspace(user: TestUser, name: string) {
  const id = crypto.randomUUID();
  sql(`
    insert into public.workspace (id, name, created_by) values ('${id}', '${name}', '${user.id}');
    insert into public.workspace_member (workspace_id, user_id, role) values ('${id}', '${user.id}', 'member');`);
  return id;
}

/** The single value a query returns, as text (`psql -tA`). */
export function sqlValue(statement: string): string {
  return execFileSync("psql", [databaseUrl(), "-v", "ON_ERROR_STOP=1", "-tA", "-c", statement])
    .toString()
    .trim();
}
