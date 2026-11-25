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
