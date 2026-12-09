import "server-only";

import bcrypt from "bcryptjs";

const BCRYPT_ROUNDS = 12;

export function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, BCRYPT_ROUNDS);
}

export function verifyPassword(
  plain: string,
  hash: string,
): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}

// Used to keep login timing similar when the email does not exist.
export const DUMMY_PASSWORD_HASH =
  "$2b$12$fHnpcKhESuoBNt4ws39HJeu.uv6I0Ixo8i/tHbkkAH3GKzX5z4Gnq";
