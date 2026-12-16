/** Trusted markup. Anything interpolated into html`` that isn't Raw gets escaped. */
export class Raw {
  constructor(readonly value: string) {}
  toString() { return this.value; }
}
export const raw = (s: string) => new Raw(s);

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escape = (s: string) => s.replace(/[&<>"']/g, (c) => ESC[c]);

type Value = Raw | string | number | null | undefined | false | Value[];
const render = (v: Value): string =>
  v == null || v === false ? '' : v instanceof Raw ? v.value : Array.isArray(v) ? v.map(render).join('') : escape(String(v));

export function html(strings: TemplateStringsArray, ...values: Value[]): Raw {
  let out = strings[0];
  values.forEach((v, i) => { out += render(v) + strings[i + 1]; });
  return new Raw(out);
}
