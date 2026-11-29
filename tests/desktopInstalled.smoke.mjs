import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {_electron} from 'playwright-core';
const {profile}=JSON.parse(await fs.readFile('tmp/standalone-e2e/latest.json','utf8'));
const executablePath=process.env.DOMEX_DESKTOP_TEST_EXECUTABLE;
if(!executablePath||!profile.includes(path.join('tmp','standalone-e2e')))throw Error('An isolated installed-app fixture is required.');
const electron=await _electron.launch({executablePath,args:[],env:{...process.env,DOMEX_DESKTOP_TEST:'1',DOMEX_DESKTOP_TEST_PROFILE:profile,DOMEX_DESKTOP_TEST_OFFLINE:'1'},timeout:45000});
try{
 const page=await electron.firstWindow();await page.waitForSelector('.desktop-titlebar',{timeout:30000});
 const info=await page.evaluate(()=>window.domexDesktop.info());assert.equal(info.version,process.env.DOMEX_DESKTOP_EXPECT_VERSION||'1.0.0');
 const saved=await page.evaluate(()=>localStorage.getItem('daily-courier-report-system-v1::desktop-fixture'));
 assert.ok(saved.includes('Offline Desktop Fixture'));assert.ok(saved.includes('90.00'));
 const baseline='tmp/standalone-install-test/report-baseline.json';
 if(process.env.DOMEX_DESKTOP_EXPECT_VERSION==='1.0.0')await fs.writeFile(baseline,saved);else assert.deepEqual(JSON.parse(saved),JSON.parse(await fs.readFile(baseline,'utf8')));
 console.log('PASS: installed version '+info.version+' preserves the isolated encrypted reports.');
}finally{await electron.close();}
