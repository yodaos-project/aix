// Generate an ABI for the existing aiui-aix library. Only its cdylib staging
// copy gets these exports. Ink still builds the original library and features.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '../../..');
const core = path.join(root, 'crates/aix');

function bindings() {
  const methods = [
    ['list', '', 'self.0.list()'],
    ['get_pages', '', 'self.0.get_pages()'],
    ['get_tools', '', 'self.0.get_tools()'],
    [
      'get_widgets',
      'locale: Option<String>',
      'match locale { Some(l) => self.0.get_widgets_for_locale(&l), None => self.0.get_widgets() }.map_err(err)?',
    ],
    ['get_permissions', '', 'self.0.get_permissions().map_err(err)?'],
    ['resolve_metadata', '', 'self.0.resolve_metadata()'],
  ];
  return `
    use super::{AixReader, crypto, xml};
    use wasm_bindgen::prelude::*;
    use serde::Serialize;
    fn err(e: impl std::fmt::Display) -> JsValue { JsValue::from_str(&e.to_string()) }
    fn js(v: impl Serialize) -> Result<JsValue,JsValue> {
        v.serialize(&serde_wasm_bindgen::Serializer::json_compatible()).map_err(err)
    }
    #[wasm_bindgen] pub struct AixReaderWasm(AixReader);
    #[wasm_bindgen] impl AixReaderWasm {
        #[wasm_bindgen(constructor)]
        pub fn new(data:Vec<u8>) -> Result<Self, JsValue> { AixReader::new(data).map(Self).map_err(err) }
        pub fn with_limits(data:Vec<u8>, limits:JsValue) -> Result<Self, JsValue> {
            AixReader::new_with_limits(data, serde_wasm_bindgen::from_value(limits).map_err(err)?).map(Self).map_err(err)
        }
        pub fn verify_signature(&self, key:&[u8]) -> Result<String,JsValue> {
            let key = crypto::PublicKey::from_bytes(key.try_into().map_err(err)?).map_err(err)?;
            self.0.verify_signature(&key).map(|r| r.package_id).map_err(err)
        }
        pub fn read_file(&self, path:&str) -> Result<Vec<u8>,JsValue> { self.0.read_file(path).map_err(err) }
        pub fn supports_engine(&self, version:&str) -> Result<bool,JsValue> { self.0.supports_engine(version).map_err(err) }
        pub fn get_agent_id(&self) -> Result<Option<String>, JsValue> { self.0.get_agent_id().map_err(err) }
        ${['get_title', 'get_version', 'get_engine']
          .map((n) => `pub fn ${n}(&self) -> Option<String> { self.0.${n}() }`)
          .join('\n')}
        ${methods
          .map(
            ([name, args, body]) =>
              `pub fn ${name}(&self, ${args}) -> Result<JsValue, JsValue> { js(${body}) }`,
          )
          .join('\n')}
    }
    #[wasm_bindgen] pub fn sha256(data:&[u8]) -> String { crypto::sha256(data) }
    #[wasm_bindgen] pub fn valid_agent_id(s:&str) -> bool { crypto::is_valid_agent_id(s) }
    #[wasm_bindgen] pub fn valid_engine(s:&str) -> bool { crypto::validate_engine_range(s).is_ok() }
    #[wasm_bindgen] pub fn calculate_package_id(entries: JsValue) -> Result<String,JsValue> {
        let values:Vec<crypto::ManifestEntry> = serde_wasm_bindgen::from_value(entries).map_err(err)?;
        Ok(crypto::calculate_package_id(&values))
    }
    #[wasm_bindgen] pub fn sign(seed:&[u8], context:&[u8], data:&[u8]) -> Result<JsValue,JsValue> {
        let key = crypto::PrivateKey::from_seed(seed.try_into().map_err(err)?);
        js((key.public_key().key_id(),key.public_key().to_bytes(),key.sign(context,data).to_bytes().as_slice()))
    }
    #[wasm_bindgen] pub fn xml_error(text:&str) -> Option<String> { xml::parse_xml(text).err() }
    #[wasm_bindgen] pub fn blocks(text:&str) -> Result<JsValue, JsValue> {
        js(xml::parse_sfc_blocks(text).into_iter().map(|b| (b.name, b.attributes, b.body, b.body_span.start)).collect::<Vec<_>>())
    }`;
}

module.exports = function buildCore(dest, target) {
  const cwd = path.join(root, 'target', 'moonbit', target, 'core');
  fs.mkdirSync(cwd, { recursive: true });
  // Avoid mutating a parent workspace or enabling cdylib in no_std builds.
  const manifest = fs
    .readFileSync(path.join(core, 'Cargo.toml'), 'utf8')
    .split('[dev-dependencies]')[0]
    .replace('crate-type = ["lib"]', 'crate-type = ["cdylib"]');
  fs.writeFileSync(
    path.join(cwd, 'Cargo.toml'),
    manifest +
      '\n[workspace]\n[package.metadata.wasm-pack.profile.release]\nwasm-opt = ["-O", "--enable-bulk-memory"]\n',
  );
  fs.copyFileSync(path.join(root, 'Cargo.lock'), path.join(cwd, 'Cargo.lock'));
  fs.cpSync(path.join(core, 'src'), path.join(cwd, 'src'), { recursive: true });
  fs.appendFileSync(path.join(cwd, 'src/lib.rs'), '\nmod generated_abi;\n');
  fs.writeFileSync(path.join(cwd, 'src/generated_abi.rs'), bindings());
  execFileSync(
    'wasm-pack',
    ['build', '--target', target, '--out-dir', dest, '--out-name', 'aix_web', '--features', 'wasm'],
    {
      cwd,
      stdio: 'inherit',
      env: { ...process.env, CARGO_TARGET_DIR: path.join(root, 'target/moonbit/cargo') },
    },
  );
  for (const name of ['.gitignore', 'package.json', 'README.md'])
    fs.rmSync(path.join(dest, name), { force: true });
};
