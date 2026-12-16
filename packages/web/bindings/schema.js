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

// We check schema compilation only, never evaluate instances. A dynamic
// reference first resolves like $ref. Dynamic scope is applied later, when
// evaluating an instance. Ajv's runtime keyword only accepts fragments and
// does not reject missing anchors. Keep it for Ajv's own meta-schemas.
function checkDynamicReferences(ajv) {
  const dynamic = ajv.getKeyword('$dynamicRef');
  const reference = ajv.getKeyword('$ref');
  ajv.removeKeyword('$dynamicRef').addKeyword({
    ...dynamic,
    code(context) {
      const { it, schema } = context;
      const { root } = it.schemaEnv;
      if (root.meta) return dynamic.code(context);

      // Ajv indexes embedded anchors, but does not register root anchors
      // in its static reference table. The root is already being compiled.
      const { uriResolver } = it.opts;
      for (const name of [root.schema.$anchor, root.schema.$dynamicAnchor]) {
        if (
          name &&
          uriResolver.resolve(it.baseId, schema) === uriResolver.resolve(root.baseId, '#' + name)
        )
          return;
      }
      reference.code(context);
    },
  });
}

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

function finiteValue(_key, value) {
  if (typeof value === 'number' && !Number.isFinite(value)) throw new Error('number out of range');
  return value;
}

export function schema(data) {
  // Even callers outside the source parser must not cache Infinity as null.
  let key;
  try {
    key = JSON.stringify(data, finiteValue);
  } catch (error) {
    return { path: '', message: error.message };
  }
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
    if (Validator === Ajv2020) checkDynamicReferences(ajv);
    validators.set(Validator, ajv);
  }
  try {
    if (!ajv.validateSchema(data))
      return { path: ajv.errors[0].instancePath, message: ajv.errorsText() };
    if (!structuralOnly(data)) {
      try {
        ajv.compile(data);
      } finally {
        // Removing only the root leaves aliases for embedded IDs and
        // anchors that can resolve to unrelated paths in the next project.
        ajv.removeSchema();
      }
    }
  } catch (error) {
    return { path: '', message: error.message };
  }
  if (key.length <= 8192) {
    if (valid.size >= 128) valid.delete(valid.keys().next().value);
    valid.set(key, true);
  }
}
