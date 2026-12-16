import { Parser } from 'acorn';
import { tsPlugin } from '@sveltejs/acorn-typescript';

const normal = Parser.extend(tsPlugin());
const declarations = Parser.extend(tsPlugin({ dts: true }));
export const grammar = (dts) => (dts ? declarations : normal);
