export function slugify(input: string, fallback = 'item'): string {
  const cleaned = input
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);

  return cleaned || fallback;
}

export function generateBranchCode(name: string, index = 1): string {
  const letters = name
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 3);
  const prefix = letters.length >= 2 ? letters : 'CBG';
  return `${prefix}${String(index).padStart(2, '0')}`;
}
