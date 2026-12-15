import { createFile } from 'mp4box';
import minVersion from 'semver/ranges/min-version';
import gte from 'semver/functions/gte';

export function readMedia(bytes) {
  try {
    const file = createFile();
    const buffer = Uint8Array.from(bytes).buffer;
    buffer.fileStart = 0;
    file.onError = (_, message) => {
      throw new Error(message);
    };
    file.appendBuffer(buffer);
    file.flush();
    const info = file.getInfo();
    if (!info.timescale || file.ftyp.size > 4096 || file.moov.size > 16777216)
      throw new Error('Invalid MP4 initialization');
    for (const t of file.moov.traks) {
      const edits = t.edts?.elst?.entries;
      if (
        edits &&
        (edits.length !== 1 ||
          edits.some(
            (e) => e.media_time < 0 || e.media_rate_integer !== 1 || e.media_rate_fraction !== 0,
          ))
      ) {
        throw new Error('MP4 only supports nonnegative, rate-one edits');
      }
    }
    const tracks = info.tracks.map(({ id, type, codec, timescale }) => ({
      id,
      type,
      codec,
      timescale,
      samples: file.getTrackSamplesInfo(id),
    }));
    file.onSegment = () => {};
    for (const { id } of tracks) file.setSegmentOptions(id, null, { nbSamples: 1 });
    const init = new Uint8Array(file.initializeSegmentation('combined').buffer);
    return {
      tracks,
      init,
      boxes: file.boxes.map(({ type, start, size, hdr_size }) => ({
        type,
        start,
        size,
        header: hdr_size,
      })),
    };
  } catch (e) {
    return { error: String(e) };
  }
}
export function supportsPrefix(engine) {
  try {
    const min = minVersion(engine.replaceAll(',', ' '));
    return min && gte(min, '0.22.0');
  } catch {
    return false;
  }
}
