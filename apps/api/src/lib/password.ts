import bcrypt from 'bcryptjs';

/**
 * bcrypt maliyeti: mevcut hash'ler kendi başlıklarında cost taşıdığı için
 * bu değerin yükseltilmesi eski kullanıcıların girişini bozmaz; yalnızca
 * yeni hash'ler daha pahalı olur.
 */
export const BCRYPT_COST = 12;

export function hashPassword(password: string) {
  return bcrypt.hash(password, BCRYPT_COST);
}

export function comparePassword(password: string, hash: string) {
  return bcrypt.compare(password, hash);
}
