import { Errors } from './errors.js';

export function getParam(value: string | string[] | undefined, name = 'id'): string {
  if (typeof value === 'string' && value.length > 0) return value;
  if (Array.isArray(value) && value.length > 0 && value[0]) return value[0];
  throw Errors.badRequest(`Missing route parameter '${name}'.`);
}
