import Ajv from 'ajv';
import Ajv04 from 'ajv-draft-04';
import draft06 from 'ajv/dist/refs/json-schema-draft-06.json';
import Ajv2019 from 'ajv/dist/2019';
import Ajv2020 from 'ajv/dist/2020';

// Match the original checker's default. Only a trailing empty fragment
// is optional. An unrecognized dialect must never fall back to another.
const drafts = new Map([
  ['http://json-schema.org/draft-04/schema', Ajv04],
  ['http://json-schema.org/draft-06/schema', Ajv],
  ['http://json-schema.org/draft-07/schema', Ajv],
  ['https://json-schema.org/draft/2019-09/schema', Ajv2019],
  ['https://json-schema.org/draft/2020-12/schema', Ajv2020],
]);

// Meta-schema validation checks keyword shapes. For local structural
// constraints the only extra compilation check is Unicode regexp syntax.
// Everything outside this subset, including IDs and references, still goes
// through full compilation. Never run a generated validator on project data.
function structuralOnly(node) {
  if (typeof node === 'boolean') return true;
  for (const key of Object.keys(node)) {
    switch (key) {
      case 'type':
      case 'title':
      case 'description':
      case 'required':
      case 'minimum':
      case 'maximum':
      case 'multipleOf':
      case 'exclusiveMinimum':
      case 'exclusiveMaximum':
      case 'minLength':
      case 'maxLength':
      case 'minProperties':
      case 'maxProperties':
      case 'minItems':
      case 'maxItems':
      case 'uniqueItems':
        break;
      case 'pattern':
        new RegExp(node.pattern, 'u');
        break;
      case 'properties':
        if (!Object.values(node.properties).every(structuralOnly)) return false;
        break;
      case 'items':
      case 'additionalProperties':
        if (Array.isArray(node[key]) || !structuralOnly(node[key])) return false;
        break;
      default:
        return false;
    }
  }
  return true;
}

// Each schema is standalone. The serialized document includes the draft, IDs
// and local references. Retain only successful compilation results, never
// validators or project objects. Cap both key length and entry count.
const validators = new Map();
const valid = new Map();
export function schema(data) {
  const key = JSON.stringify(data);
  if (valid.has(key)) {
    valid.delete(key);
    valid.set(key, true);
    return;
  }
  const dialect = data.$schema;
  const Validator =
    dialect === undefined
      ? Ajv2020
      : typeof dialect === 'string' && drafts.get(dialect.replace(/#$/, ''));
  if (!Validator) return { path: '/$schema', message: 'Unknown JSON Schema dialect' };
  let ajv = validators.get(Validator);
  if (!ajv) {
    ajv = new Validator({
      strict: false,
      logger: false,
      validateFormats: false,
      addUsedSchema: false,
    });
    if (Validator === Ajv) ajv.addMetaSchema(draft06);
    validators.set(Validator, ajv);
  }
  try {
    if (!ajv.validateSchema(data))
      return { path: ajv.errors[0].instancePath, message: ajv.errorsText() };
    if (!structuralOnly(data)) ajv.compile(data);
  } catch (error) {
    return { path: '', message: error.message };
  } finally {
    if (data && typeof data === 'object') ajv.removeSchema(data);
  }
  if (key.length <= 8192) {
    if (valid.size >= 128) valid.delete(valid.keys().next().value);
    valid.set(key, true);
  }
}
