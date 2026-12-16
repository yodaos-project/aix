// Keep this static URL in its own module so downstream bundlers can
// resolve and fingerprint the packer in both worker and main-thread builds.
export async function loadPacker(input) {
  let data = input?.module_or_path ?? input ?? new URL('./aix_web_bg.wasm', import.meta.url);
  if (data instanceof WebAssembly.Module) return data;
  if (typeof data === 'string' || data instanceof URL || data instanceof Request)
    data = await fetch(data);
  if (data instanceof Response) {
    const type = data.headers.get('content-type') ?? '';
    if (!data.ok || /^text\/html\b/i.test(type)) {
      const source = data.url ? ' from ' + data.url : '';
      throw new Error(
        `Failed to load AIX packer Wasm${source} (HTTP ${data.status}, ${type || 'unknown content type'})`,
      );
    }
    data = await data.arrayBuffer();
  }
  return WebAssembly.compile(data);
}
