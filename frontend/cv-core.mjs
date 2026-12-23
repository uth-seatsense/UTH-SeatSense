import {readFileSync,writeFileSync,copyFileSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
const src='node_modules/@ffmpeg/core/dist/umd/ffmpeg-core';
copyFileSync(src+'.js','dist/cv-core.js');
writeFileSync('dist/cv-core.bin',gzipSync(readFileSync(src+'.wasm')));
