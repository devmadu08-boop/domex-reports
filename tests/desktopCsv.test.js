import test from 'node:test';
import assert from 'node:assert/strict';
import {reportCsv} from '../shared/desktopCsv.js';
test('CSV export preserves zero and Unicode, quotes separators, and neutralizes spreadsheet formulas',()=>{const csv=reportCsv([['Name','Count'],['Courier, "One"',0],['සිංහල','=SUM(A1)'],[' spaced',' \t+FORMULA']]);assert.ok(csv.startsWith('\uFEFF'));assert.ok(csv.includes('"Courier, ""One""","0"'));assert.ok(csv.includes('සිංහල'));assert.ok(csv.includes('"\'=SUM(A1)"'));assert.ok(csv.includes('"\' \t+FORMULA"'));});
