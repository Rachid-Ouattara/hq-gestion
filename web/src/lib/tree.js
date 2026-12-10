/** Aplatit une liste plate (avec parent_id) en tableau trié parent → enfants,
 * avec une profondeur (depth) par nœud — pour indentation simple (colonnes
 * de tableau, <option> de <select>) sans composant récursif dédié. */
export function flattenTree(items, { idKey = 'id', parentKey = 'parent_id' } = {}) {
  const byParent = new Map();
  for (const item of items) {
    const key = item[parentKey] || null;
    if (!byParent.has(key)) byParent.set(key, []);
    byParent.get(key).push(item);
  }
  const out = [];
  const visit = (parentId, depth) => {
    for (const item of byParent.get(parentId) || []) {
      out.push({ ...item, depth });
      visit(item[idKey], depth + 1);
    }
  };
  visit(null, 0);
  return out;
}
