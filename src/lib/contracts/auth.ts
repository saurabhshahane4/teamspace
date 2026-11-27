import { z } from "zod";

/** `POST /api/auth/sign-in` (docs/api.md §3.1). */
export const SignInInput = z.strictObject({
  email: z.string().trim().toLowerCase().pipe(z.email()),
  password: z.string().min(1),
});
export type SignInInput = z.infer<typeof SignInInput>;

export interface SignInResult {
  redirectTo: string;
}

/** `POST /api/auth/reset-password` (docs/api.md §3.1, AC-40). */
export const ResetPasswordBody = z.strictObject({
  email: z.string().trim().toLowerCase().pipe(z.email()),
});
export type ResetPasswordBody = z.infer<typeof ResetPasswordBody>;

/** The one body reset-password answers with, whether or not the email has an account (AC-40). */
export interface ResetPasswordResult {
  ok: true;
}

/**
 * `POST /api/auth/update-password` (AC-40): the same rule as sign-in; Supabase Auth applies its
 * own minimum and the route maps a refusal to validation_failed.
 */
export const UpdatePasswordBody = z.strictObject({
  password: z.string().min(1),
});
export type UpdatePasswordBody = z.infer<typeof UpdatePasswordBody>;
