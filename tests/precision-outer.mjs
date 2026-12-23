// Mars to Neptune and their major moons: native path against Skyfield.
// The same check runs in tests/precision.mjs and its --report.
import {outerNativeCheck} from './precision-outer-check.js';
console.log(JSON.stringify(await outerNativeCheck(),null,2));
