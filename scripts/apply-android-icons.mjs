import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const SOURCE_RES = path.join(ROOT, 'android-icons', 'res');
const ANDROID_RES = path.join(ROOT, 'android', 'app', 'src', 'main', 'res');
const MANIFEST_PATH = path.join(ROOT, 'android', 'app', 'src', 'main', 'AndroidManifest.xml');

const DENSITIES = [
  { name: 'mipmap-mdpi', legacy: 48, adaptive: 108 },
  { name: 'mipmap-hdpi', legacy: 72, adaptive: 162 },
  { name: 'mipmap-xhdpi', legacy: 96, adaptive: 216 },
  { name: 'mipmap-xxhdpi', legacy: 144, adaptive: 324 },
  { name: 'mipmap-xxxhdpi', legacy: 192, adaptive: 432 },
];

const OLD_CAPACITOR_LAUNCHER_FILES = [
  'drawable/ic_launcher_background.xml',
  'drawable/ic_launcher_foreground.xml',
  'drawable-v24/ic_launcher_foreground.xml',
  'drawable-v24/ic_launcher_background.xml',
  'mipmap-anydpi-v26/ic_launcher.xml',
  'mipmap-anydpi-v26/ic_launcher_round.xml',
];

function readPngDimensions(filePath) {
  const buf = fs.readFileSync(filePath);
  // PNG signature check (89 50 4E 47 0D 0A 1A 0A)
  if (buf.length < 24 || buf.readUInt32BE(0) !== 0x89504e47 || buf.readUInt32BE(4) !== 0x0d0a1a0a) {
    throw new Error(`Keine gültige PNG-Datei: ${filePath}`);
  }
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), bytes: buf.length };
}

function verifySourceIcons() {
  if (!fs.existsSync(SOURCE_RES)) {
    throw new Error(`Icon-Quelle fehlt: ${SOURCE_RES}`);
  }
  for (const d of DENSITIES) {
    const dir = path.join(SOURCE_RES, d.name);
    for (const [file, expected] of [
      ['ic_launcher.png', d.legacy],
      ['ic_launcher_round.png', d.legacy],
      ['ic_launcher_foreground.png', d.adaptive],
      ['ic_launcher_background.png', d.adaptive],
    ]) {
      const target = path.join(dir, file);
      if (!fs.existsSync(target)) {
        throw new Error(`Pflicht-Icon fehlt: ${target}`);
      }
      const info = readPngDimensions(target);
      if (info.width !== expected || info.height !== expected) {
        throw new Error(
          `Falsche Größe bei ${d.name}/${file}: ${info.width}x${info.height} statt ${expected}x${expected}`
        );
      }
    }
  }
  for (const rel of [
    'mipmap-anydpi-v26/ic_launcher.xml',
    'mipmap-anydpi-v26/ic_launcher_round.xml',
    'values/ic_launcher_background.xml',
  ]) {
    const full = path.join(SOURCE_RES, rel);
    if (!fs.existsSync(full)) {
      throw new Error(`Adaptive-Icon-Datei fehlt: ${full}`);
    }
  }
  console.log('✓ Alle SCOOTERLAB-X Android-Quell-Icons geprüft (mdpi–xxxhdpi + adaptive XML + values).');
}

function removeOldCapacitorLauncherFiles(resDir) {
  let removed = 0;
  for (const rel of OLD_CAPACITOR_LAUNCHER_FILES) {
    const full = path.join(resDir, rel);
    if (fs.existsSync(full)) {
      fs.rmSync(full, { force: true });
      console.log(`  Entfernt (altes Capacitor-Icon): res/${rel}`);
      removed++;
    }
  }
  // Remove any stale ic_launcher* files (.png, .webp, .xml) in mipmap-* and drawable* directories
  if (fs.existsSync(resDir)) {
    for (const entry of fs.readdirSync(resDir)) {
      if (!entry.startsWith('mipmap-') && entry !== 'drawable' && !entry.startsWith('drawable-')) continue;
      const subDir = path.join(resDir, entry);
      if (!fs.statSync(subDir).isDirectory()) continue;
      for (const file of fs.readdirSync(subDir)) {
        if (file.startsWith('ic_launcher')) {
          fs.rmSync(path.join(subDir, file), { force: true });
          removed++;
        }
      }
    }
  }
  console.log(`✓ Alte Launcher-Dateien bereinigt (${removed} Dateien entfernt).`);
}

function copyIconsIntoAndroidRes() {
  fs.cpSync(SOURCE_RES, ANDROID_RES, { recursive: true, force: true });

  // Double-check every destination file exists and matches expected dimensions
  for (const d of DENSITIES) {
    const dir = path.join(ANDROID_RES, d.name);
    for (const [file, expected] of [
      ['ic_launcher.png', d.legacy],
      ['ic_launcher_round.png', d.legacy],
      ['ic_launcher_foreground.png', d.adaptive],
      ['ic_launcher_background.png', d.adaptive],
    ]) {
      const target = path.join(dir, file);
      const srcInfo = readPngDimensions(path.join(SOURCE_RES, d.name, file));
      const dstInfo = readPngDimensions(target);
      if (dstInfo.width !== expected || dstInfo.height !== expected || dstInfo.bytes !== srcInfo.bytes) {
        throw new Error(`Kopierprüfung fehlgeschlagen für res/${d.name}/${file}`);
      }
    }
  }

  // Ensure no Capacitor vector launcher XML crept back in
  for (const bad of ['drawable/ic_launcher_background.xml', 'drawable-v24/ic_launcher_foreground.xml']) {
    if (fs.existsSync(path.join(ANDROID_RES, bad))) {
      throw new Error(`Altes Capacitor-Vektor-Icon ist noch vorhanden: res/${bad}`);
    }
  }

  // Verify adaptive XML does not reference @drawable/ic_launcher_foreground
  for (const xmlRel of ['mipmap-anydpi-v26/ic_launcher.xml', 'mipmap-anydpi-v26/ic_launcher_round.xml']) {
    const xml = fs.readFileSync(path.join(ANDROID_RES, xmlRel), 'utf8');
    if (xml.includes('@drawable/ic_launcher_foreground') || xml.includes('@drawable/ic_launcher_background')) {
      throw new Error(`${xmlRel} verweist noch auf alte Capacitor-@drawable-Ressourcen!`);
    }
    if (!xml.includes('@mipmap/ic_launcher_foreground') || !xml.includes('@color/ic_launcher_background')) {
      throw new Error(`${xmlRel} verweist nicht auf @mipmap/ic_launcher_foreground / @color/ic_launcher_background!`);
    }
  }

  console.log('✓ Alle SCOOTERLAB-X Icons erfolgreich nach android/app/src/main/res/ übertragen und verifiziert.');
}

function patchAndVerifyManifest() {
  if (!fs.existsSync(MANIFEST_PATH)) {
    throw new Error(`AndroidManifest.xml nicht gefunden: ${MANIFEST_PATH}`);
  }
  let xml = fs.readFileSync(MANIFEST_PATH, 'utf8');
  const appTagMatch = xml.match(/<application\b[^>]*>/);
  if (!appTagMatch) {
    throw new Error('<application>-Tag nicht in AndroidManifest.xml gefunden.');
  }
  let appTag = appTagMatch[0];

  // Remove any duplicate existing icon/roundIcon attributes before setting once cleanly
  appTag = appTag.replace(/\s+android:icon="[^"]*"/g, '');
  appTag = appTag.replace(/\s+android:roundIcon="[^"]*"/g, '');
  appTag = appTag.replace(
    '<application',
    '<application\n        android:icon="@mipmap/ic_launcher"\n        android:roundIcon="@mipmap/ic_launcher_round"'
  );

  xml = xml.replace(appTagMatch[0], appTag);
  fs.writeFileSync(MANIFEST_PATH, xml, 'utf8');

  const verify = fs.readFileSync(MANIFEST_PATH, 'utf8');
  const iconMatches = verify.match(/android:icon="@mipmap\/ic_launcher"/g) || [];
  const roundMatches = verify.match(/android:roundIcon="@mipmap\/ic_launcher_round"/g) || [];
  if (iconMatches.length !== 1 || roundMatches.length !== 1) {
    throw new Error(
      `AndroidManifest.xml Verifizierung fehlgeschlagen (icon=${iconMatches.length}, roundIcon=${roundMatches.length}).`
    );
  }
  console.log('✓ AndroidManifest.xml geprüft: android:icon="@mipmap/ic_launcher" & android:roundIcon="@mipmap/ic_launcher_round" (je genau 1x).');
}

function main() {
  const verifyOnly = process.argv.includes('--verify-source');
  verifySourceIcons();
  if (verifyOnly) {
    console.log('✓ Source-only Check abgeschlossen.');
    return;
  }
  if (!fs.existsSync(ANDROID_RES)) {
    throw new Error(`Android-Ressourcenordner fehlt (${ANDROID_RES}). Zuerst "npx cap add android" ausführen.`);
  }
  removeOldCapacitorLauncherFiles(ANDROID_RES);
  copyIconsIntoAndroidRes();
  patchAndVerifyManifest();
}

main();
