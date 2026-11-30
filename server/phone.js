// Nepal phone number check, shared by the server and the screens.
// Accepts mobiles (98XXXXXXXX, 97XXXXXXXX, 96XXXXXXXX) and landlines with area code
// (e.g. 01-4123456 → 014123456), with or without +977, spaces or dashes.
// Returns { phone } (digits only, no country code) or { error }.

export const checkPhone = (raw) => {
  const input = String(raw ?? '').trim()
  if (!input) return { error: 'Phone number is required' }
  if (/[^\d\s\-+().]/.test(input)) return { error: 'Phone number can only contain digits' }

  let digits = input.replace(/\D/g, '')
  if (digits.startsWith('977') && digits.length > 10) digits = digits.slice(3)

  if (/^9[678]\d{8}$/.test(digits)) return { phone: digits }
  if (/^0\d{8}$/.test(digits)) return { phone: digits }

  if (digits.startsWith('9')) return { error: 'Mobile numbers have 10 digits and start with 96, 97 or 98' }
  if (digits.startsWith('0')) return { error: 'Landline numbers need the area code, e.g. 01-4123456' }
  return { error: 'Enter a valid Nepal mobile (98XXXXXXXX) or landline number' }
}

// 9841234567 → 984-1234567, 014123456 → 01-4123456
export const formatPhone = (phone) => {
  if (!phone) return ''
  if (/^9\d{9}$/.test(phone)) return `${phone.slice(0, 3)}-${phone.slice(3)}`
  if (/^0\d{8}$/.test(phone)) return `${phone.slice(0, 2)}-${phone.slice(2)}`
  return phone
}
