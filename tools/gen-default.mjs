// Regenera firmware/kitsugen/default_project.h a partir de las caras predeterminadas.
// Uso: node tools/gen-default.mjs
import { writeFileSync } from 'node:fs';
import { defaultProject } from '../web/js/model.js';
import { encodeProject, toCHeader } from '../web/js/binary.js';

const p = defaultProject();
const bin = encodeProject(p);
const out = new URL('../firmware/kitsugen/default_project.h', import.meta.url);
writeFileSync(out, toCHeader(bin, p.name));
console.log(`default_project.h: ${bin.length} bytes, ${p.expressions.length} expresiones`);
