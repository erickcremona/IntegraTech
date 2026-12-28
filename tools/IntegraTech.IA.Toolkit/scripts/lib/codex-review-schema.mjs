// Adapter for the versioned review contract only. Codex requires each property
// to be present, even when the internal contract allows it to be omitted.
export function codexReviewSchema(schema, optional = false) {
  const result = { ...schema };
  if (schema.properties) {
    result.properties = Object.fromEntries(Object.entries(schema.properties).map(([key, child]) =>
      [key, codexReviewSchema(child, !schema.required?.includes(key))]));
    result.required = Object.keys(result.properties);
    result.additionalProperties = false;
  }
  if (schema.items) result.items = codexReviewSchema(schema.items);
  if (!result.type) {
    if ('const' in schema) result.type = Number.isInteger(schema.const) ? 'integer' : typeof schema.const;
    else if (schema.enum?.every(value => typeof value === 'string')) result.type = 'string';
    else throw new Error('Tipo ausente no esquema de transporte de revisão.');
  }
  if (optional) {
    result.type = [...new Set([result.type].flat().concat('null'))];
    if (schema.enum) result.enum = [...new Set([...schema.enum, null])];
    if ('const' in schema) {
      result.enum = [schema.const, null];
      delete result.const;
    }
  }
  return result;
}

export function fromCodexReview(schema, value) {
  if (value === null) return value;
  if (Array.isArray(value) && schema.items) return value.map(item => fromCodexReview(schema.items, item));
  if (schema.properties && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value)
      .filter(([key, item]) => item !== null || !Object.hasOwn(schema.properties, key) || schema.required?.includes(key))
      .map(([key, item]) => [key, Object.hasOwn(schema.properties, key) ? fromCodexReview(schema.properties[key], item) : item]));
  }
  return value;
}
