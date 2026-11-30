import crypto from 'crypto'

// Logins: staff use a 4-digit PIN on the keypad; admins use a password (letters and
// numbers) typed into a hidden field, so onlookers can't read it off the keypad.
// Admin passwords are stored as a salted scrypt hash, never in plain text.

export const hashPassword = (password) => {
  const salt = crypto.randomBytes(16).toString('hex')
  const hash = crypto.scryptSync(password, salt, 32).toString('hex')
  return `scrypt:${salt}:${hash}`
}

export const verifyPassword = (password, stored) => {
  if (!stored || typeof password !== 'string') return false
  const [, salt, hash] = stored.split(':')
  const candidate = crypto.scryptSync(password, salt, 32)
  const expected = Buffer.from(hash, 'hex')
  return candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected)
}

// At least 6 characters, with at least one letter and one number
export const passwordError = (pw) => {
  if (typeof pw !== 'string' || pw.length < 6) return 'Password must be at least 6 characters'
  if (!/[a-zA-Z]/.test(pw) || !/\d/.test(pw)) return 'Use both letters and numbers'
  return null
}

// What the browser may see about a user: never the PIN or password hash
// eslint-disable-next-line no-unused-vars
export const publicUser = ({ pin: _pin, passwordHash: _hash, ...rest }) => ({ ...rest, hasPassword: !!_hash })

// Find who a PIN or password belongs to. An admin who has set a password can only log
// in with it; an admin who hasn't yet logs in with their PIN once and must set one.
export const findLogin = (users, secret) => {
  if (typeof secret !== 'string' || !secret) return null
  const byPassword = users.find(u => u.role === 'admin' && u.passwordHash && verifyPassword(secret, u.passwordHash))
  if (byPassword) return byPassword
  return users.find(u => u.pin && u.pin === secret && !(u.role === 'admin' && u.passwordHash)) || null
}
