// Synchronous bindings install all providers up front. The async Web SDK
// requests one only when the engine actually reaches the corresponding API.
const providers = Object.create(null);
export class Needed {
  constructor(key) {
    this.key = key;
  }
}
export function install(modules) {
  Object.assign(providers, modules);
}
export function use(key) {
  const provider = providers[key];
  if (!provider) throw new Needed(key);
  return provider();
}
