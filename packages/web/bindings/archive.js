// Synchronous buffer adapter for the MoonBit linear-memory Wasm module.
export function writer(module) {
  const headers = [new Uint8Array(98), new Uint8Array(58)];
  const views = headers.map((x) => new DataView(x.buffer));
  let name, file, input, payload, files, index, chunks, lengths;
  const { exports: wasm } = new WebAssembly.Instance(module, {
    aix: {
      aix_host_at: (i) => name[i],
      aix_host_next_file() {
        file = files[index++];
        name = file.name;
        input = payload = file.data;
        return name.length;
      },
      aix_host_receive(offset) {
        new Uint8Array(wasm.memory.buffer, offset >>> 0, input.length).set(input);
      },
      aix_host_send(offset, size) {
        // The allocation is borrowed only for this callback.
        payload = new Uint8Array(wasm.memory.buffer, offset >>> 0, size).slice();
      },
      aix_host_field(key) {
        if (key === 0) return BigInt(input.length);
        if (key === 1) return name.length !== file.path.length ? 1n : 0n;
        return BigInt(lengths[key - 2]);
      },
      aix_host_write_word(buffer, offset, value, width) {
        if (width === 2) views[buffer].setUint16(offset, value, true);
        else views[buffer].setUint32(offset, value, true);
      },
      aix_host_append(dest, source, offset, length) {
        if (source === 4) {
          for (const chunk of chunks[1]) chunks[0].push(chunk);
          lengths[0] += lengths[1];
          return;
        }
        const chunk =
          source === 2
            ? name
            : source === 3
              ? payload
              : headers[source].slice(offset, offset + length);
        chunks[dest].push(chunk);
        lengths[dest] += chunk.length;
      },
    },
  });
  function image(bytes, jpeg, level, path) {
    input = payload = bytes;
    try {
      if (bytes.length > 0x7fffffff) throw new Error('Image is too large');
      if (wasm.aix_mbt_image(bytes.length, jpeg, level) !== 0)
        throw new Error('Invalid ' + (jpeg ? 'JPEG' : 'PNG') + ' image');
      return payload;
    } catch (error) {
      throw new Error('Failed to optimize ' + path + ': ' + error.message, { cause: error });
    } finally {
      input = payload = undefined;
    }
  }
  return {
    png: (data, level, path) => image(data, 0, level, path),
    jpeg: (data, quality, path) => image(data, 1, quality, path),
    classify(bytes, source) {
      name = bytes;
      const offset = wasm.aix_mbt_path(bytes.length, +source);
      if (offset > 0) name = bytes.subarray(offset);
      return { offset, kind: wasm.aix_mbt_kind(name.length), role: wasm.aix_mbt_role(name.length) };
    },
    archive(entries) {
      files = entries;
      index = 0;
      chunks = [[], []];
      lengths = [0, 0];
      try {
        const code = wasm.aix_mbt_archive(entries.length);
        if (code)
          throw new Error(code === 1 ? 'ZIP name too long' : 'ZIP entry exceeds supported size');
        const bytes = new Uint8Array(lengths[0]);
        let offset = 0;
        for (const chunk of chunks[0]) {
          bytes.set(chunk, offset);
          offset += chunk.length;
        }
        return bytes;
      } finally {
        chunks = files = name = file = input = payload = undefined;
      }
    },
  };
}
