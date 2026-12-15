import { install } from './optional.js';
import * as typescript from './typescript.js';
import * as media from './media.js';
import * as schema from './schema.js';
import detector from 'jschardet';

install({
  typescript: () => typescript,
  media: () => media,
  schema: () => schema,
  charset: () => ({ default: detector }),
});

export { default } from './sdk.js';
export * from './sdk.js';
