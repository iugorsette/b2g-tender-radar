export const regions = [
  { code: 'N', label: 'Norte', states: ['AC', 'AM', 'AP', 'PA', 'RO', 'RR', 'TO'] },
  { code: 'NE', label: 'Nordeste', states: ['AL', 'BA', 'CE', 'MA', 'PB', 'PE', 'PI', 'RN', 'SE'] },
  { code: 'CO', label: 'Centro-Oeste', states: ['DF', 'GO', 'MS', 'MT'] },
  { code: 'SE', label: 'Sudeste', states: ['ES', 'MG', 'RJ', 'SP'] },
  { code: 'S', label: 'Sul', states: ['PR', 'RS', 'SC'] },
];

export const maxMunicipalities = 50;

export type Municipality = readonly [code: string, name: string, uf: string];

export function sortedUnique(values: string[]): string[] {
  return [...new Set(values)].sort();
}

export function expandStates(ufs: string[], selectedRegions: string[]): string[] {
  return sortedUnique([
    ...ufs, ...regions.filter(region => selectedRegions.includes(region.code)).flatMap(region => region.states),
  ]);
}

export function toggleSelection(values: string[], value: string): string[] {
  return values.includes(value) ? values.filter(item => item !== value) : sortedUnique([...values, value]);
}

export function normalizeMunicipalityQuery(value: string): string {
  return value.trim().toLocaleLowerCase('pt-BR').normalize('NFD').replace(/\p{M}/gu, '');
}

export function parseMaskedValue(raw: string): string | null {
  const value = raw.trim().replace(/^R\$\s*/, '');
  if (!/^[\d.,]*$/.test(value)) return null;
  const digits = value.replace(/[.,]/g, '');
  if (!digits) return '';
  const padded = digits.padStart(3, '0');
  return normalizeValue(padded.slice(0, -2) + '.' + padded.slice(-2));
}

function normalizeValue(value: string): string | null {
  const canonical = value.replace(/^0+(?=\d)/, '');
  if (!/^\d{1,14}(?:\.\d{1,2})?$/.test(canonical)) return null;
  return canonical.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
}

export function parseUrlValue(value: string | null): string {
  return normalizeValue(value ?? '') ?? '';
}

function cents(value: string): bigint {
  const [whole, fraction = ''] = value.split('.');
  return BigInt(whole + fraction.padEnd(2, '0'));
}

export function isInverted(minimum: string, maximum: string): boolean {
  return minimum !== '' && maximum !== '' && cents(minimum) > cents(maximum);
}

export function formatMaskedValue(value: string): string {
  if (!value) return '';
  const [whole, fraction = ''] = value.split('.');
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ',' + fraction.padEnd(2, '0');
}

export function formatFilterValue(value: string): string {
  return 'R$ ' + formatMaskedValue(value);
}
