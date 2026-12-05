import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {formatLoginCommand} from '../ai-service.mjs';
import {normalizeSyncURL} from '../prototype/personal-sync.js';
test('desktop origin can pair only with itself; remote webpage cannot choose internal scheme',()=>{assert.equal(normalizeSyncURL('guanlan://app',{origin:'guanlan://app'}),'guanlan://app');assert.throws(()=>normalizeSyncURL('guanlan://app',{origin:'https://example.com'}));assert.throws(()=>normalizeSyncURL('guanlan://elsewhere',{origin:'guanlan://app'}));});
test('Windows account login is PowerShell syntax with executable paths escaped',()=>{assert.equal(formatLoginCommand("C:\\Jane's Tools\\codex.exe",'codex','win32'),"& 'C:\\Jane''s Tools\\codex.exe' login --device-auth");assert.equal(formatLoginCommand('C:\\Tools\\agy.exe','antigravity','win32'),"$env:AGY_CLI_DISABLE_AUTO_UPDATE='true'; & 'C:\\Tools\\agy.exe' -p /usage");assert.equal(formatLoginCommand("/Users/a'b/codex",'codex','darwin'),"'/Users/a'\\''b/codex' login --device-auth");});
test('desktop data paths and bridge are independent from installed program directory',async()=>{const main=await readFile('desktop/main.cjs','utf8'),stage=await readFile('scripts/stage-desktop.mjs','utf8');assert.match(main,/GUANLAN_TV_DIR:path.join\(directory,'data','tradingview'\)/);assert.match(main,/PORT:'0'/);assert.match(main,/x-guanlan-desktop/);assert.match(main,/contextIsolation:true,sandbox:true,webSecurity:true/);assert.doesNotMatch(stage,/cp\(['"]data/);});
