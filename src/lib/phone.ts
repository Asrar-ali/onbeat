/** What a phone number may look like when typed: digits, spaces and + ( ) . - only, a plus only at the start. */
export const PHONE = /^\+?[\d\s().-]{2,30}$/;

/** A phone number a person could dial: the pattern above and at least three digits. */
export const isPhone = (phone: string): boolean => PHONE.test(phone) && phone.replace(/\D/g, "").length >= 3;
