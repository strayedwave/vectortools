export function normalizeCatalogId(value) {
  return String(value ?? "").trim().replace(/-+$/, "");
}

export function formatCatalog(id, number) {
  return [normalizeCatalogId(id), String(number ?? "").trim()]
    .filter(Boolean).join("-");
}

export function presetForm(form, defaults) {
  const result = {};
  for (const key of Object.keys(defaults)) {
    if (Object.hasOwn(form, key)) result[key] = form[key];
  }
  if (typeof result.catalogManagementId !== "string") {
    const match = /^(.*?)(\d+)$/.exec(
      String(result.catalogNumber ?? "").trim(),
    );
    if (match) {
      result.catalogManagementId = match[1];
      result.catalogNumber = match[2];
    }
  }
  if (typeof result.catalogManagementId === "string") {
    result.catalogManagementId = normalizeCatalogId(result.catalogManagementId);
  }
  return result;
}

export function persistPresets(storage, key, presets) {
  storage.setItem(key, JSON.stringify(presets));
  return presets;
}

export function canExport(
  renderedKey,
  currentKey,
  phase,
  dragging,
  fontAvailable,
) {
  return phase === "ready" && renderedKey === currentKey && !dragging &&
    fontAvailable;
}
