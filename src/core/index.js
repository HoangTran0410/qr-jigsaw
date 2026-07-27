// Điểm vào duy nhất của phần lõi — phần giao diện chỉ import từ đây.
export { TRANSFORM_NAMES } from './tables.js';
export { applyTransform, detectModuleSize, detectGeometry } from './geometry.js';
export { buildTemplate, readFormat, formatCodeword } from './template.js';
export { makeQR } from './encoder.js';
export { decodeQR } from './decoder.js';
export { solve, STOP_MARGIN } from './solver.js';
