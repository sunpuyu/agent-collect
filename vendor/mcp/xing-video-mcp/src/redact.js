const BEARER_PATTERN = /(Bearer\s+)[^\s"',}]+/gi;
const SK_PATTERN = /sk-[A-Za-z0-9._-]{6,}/g;

/**
 * Remove credentials from anything that might be logged or returned to the model.
 * `extraSecrets` covers keys that do not look like `sk-...`.
 */
export function redact(value, extraSecrets = []) {
  let text = String(value ?? '');
  for (const secret of extraSecrets) {
    if (secret && String(secret).length >= 6) text = text.split(String(secret)).join('***');
  }
  text = text.replace(BEARER_PATTERN, '$1***');
  text = text.replace(SK_PATTERN, 'sk-***');
  return text;
}
