// صالتي — نسخة العرض: يبني برنامج الويندوز وملف تثبيته.
//   1) ملف العرض (build.mjs)  2) مجلد البرنامج (electron-builder --dir)
//   3) أيقونة صالتي ومعلومات البرنامج على Salati.exe (resedit)  4) ملف التثبيت (makensis، بالعربي)
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import * as ResEdit from 'resedit';
import { HERE } from './bundle.mjs';

const ELECTRON = join(HERE, 'electron');
const VERSION = JSON.parse(readFileSync(join(ELECTRON, 'package.json'), 'utf8')).version;
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { stdio: 'inherit', cwd: HERE, ...opts });

if (!process.argv.includes('--skip-build')) run('node', ['build.mjs']);
run('npx', ['electron-builder', '--win', 'dir', '--x64', '--projectDir', 'electron', '--publish', 'never']);

const unpacked = join(HERE, 'out', 'win', 'win-unpacked');
// Only WebGPU uses it, and without it Chromium falls back to d3dcompiler_47.dll. The demo draws no 3D, and
// with it the installer passes GitHub's 100 MiB limit for a file.
rmSync(join(unpacked, 'dxcompiler.dll'), { force: true });
const exePath = join(unpacked, 'Salati.exe');
const exe = ResEdit.NtExecutable.from(readFileSync(exePath), { ignoreCert: true });
const res = ResEdit.NtExecutableResource.from(exe);
const icon = ResEdit.Data.IconFile.from(readFileSync(join(ELECTRON, 'build', 'icon.ico')));
ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, 1, 1033, icon.icons.map((i) => i.data));
const info = ResEdit.Resource.VersionInfo.fromEntries(res.entries)[0];
const [major, minor, patch] = VERSION.split('.').map(Number);
info.setFileVersion(major, minor, patch, 0, 1033);
info.setProductVersion(major, minor, patch, 0, 1033);
info.setStringValues({ lang: 1033, codepage: 1200 }, {
  CompanyName: 'صالتي',
  FileDescription: 'صالتي — نسخة العرض',
  ProductName: 'صالتي',
  InternalName: 'Salati',
  OriginalFilename: 'Salati.exe',
  LegalCopyright: '© 2026 صالتي',
  FileVersion: VERSION,
  ProductVersion: VERSION,
});
info.outputToResourceEntries(res.entries);
res.outputResource(exe);
writeFileSync(exePath, Buffer.from(exe.generate()));
console.log('Salati.exe: أيقونة صالتي ومعلومات البرنامج');

mkdirSync(join(HERE, 'out'), { recursive: true });
const setup = join(HERE, 'out', `Salati-Demo-Setup-${VERSION}.exe`);
run('makensis', ['-V2', `-DSRC=${unpacked}`, `-DOUT=${setup}`, `-DVERSION=${VERSION}`, join(ELECTRON, 'installer.nsi')], { cwd: ELECTRON });
console.log(`ملف التثبيت: ${setup} — ${(statSync(setup).size / 1048576).toFixed(1)} MiB`);
