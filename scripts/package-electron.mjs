import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const ELECTRON_DIST_DIR = path.join(ROOT_DIR, 'node_modules', 'electron', 'dist');
const OUT_ROOT = path.join(ROOT_DIR, 'dist-electron');
const OUT_DIR = path.join(OUT_ROOT, 'PostChatClick-win32-x64');
const APP_DIR = path.join(OUT_DIR, 'resources', 'app');

const SERVER_ROOT_DEPS = ['express', 'cors', 'socket.io', 'pg'];
const EXCLUDED_PREFIXES = ['@capacitor/', '@types/', '@vitejs/', 'vite', 'electron', 'react', 'react-dom', 'typescript', 'concurrently', 'wait-on', 'esbuild', 'lucide-react', 'qrcode', 'socket.io-client'];

function isExcludedPackage(pkgName) {
  return EXCLUDED_PREFIXES.some((prefix) =>
    prefix.endsWith('/') ? pkgName.startsWith(prefix) : pkgName === prefix
  );
}

function resolvePackageDir(pkgName, fromDir) {
  let curr = fromDir;
  while (true) {
    const candidate = path.join(curr, 'node_modules', pkgName);
    const pkgJsonPath = path.join(candidate, 'package.json');
    if (fs.existsSync(pkgJsonPath)) {
      return candidate;
    }
    const parent = path.dirname(curr);
    if (parent === curr || curr === ROOT_DIR) {
      break;
    }
    curr = parent;
  }
  const rootCandidate = path.join(ROOT_DIR, 'node_modules', pkgName);
  if (fs.existsSync(path.join(rootCandidate, 'package.json'))) {
    return rootCandidate;
  }
  return null;
}

function collectRuntimeDeps(rootDeps) {
  const visitedDirs = new Set();
  const queue = [];
  const resolvedPackages = [];

  for (const dep of rootDeps) {
    const dir = resolvePackageDir(dep, ROOT_DIR);
    if (!dir) {
      throw new Error(`Missing required server dependency: ${dep}`);
    }
    queue.push({ name: dep, dir });
  }

  while (queue.length > 0) {
    const { name, dir } = queue.shift();
    const realDir = fs.realpathSync(dir);
    if (visitedDirs.has(realDir)) continue;
    if (isExcludedPackage(name)) continue;

    visitedDirs.add(realDir);
    const relFromRootNodeModules = path.relative(path.join(ROOT_DIR, 'node_modules'), dir);
    if (relFromRootNodeModules.startsWith('..')) {
      throw new Error(`Resolved dependency outside root node_modules: ${dir}`);
    }
    resolvedPackages.push({ name, srcDir: dir, relNodeModulesPath: relFromRootNodeModules });

    const pkgJson = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    const allDeps = {
      ...(pkgJson.dependencies || {}),
      ...(pkgJson.optionalDependencies || {}),
    };

    for (const childName of Object.keys(allDeps)) {
      if (isExcludedPackage(childName)) continue;
      const childDir = resolvePackageDir(childName, dir);
      if (childDir) {
        queue.push({ name: childName, dir: childDir });
      }
    }
  }

  return resolvedPackages;
}

function copyFilteredDir(srcDir, dstDir, filterFn) {
  fs.mkdirSync(dstDir, { recursive: true });
  const entries = fs.readdirSync(srcDir, { withFileTypes: true });
  for (const entry of entries) {
    const srcPath = path.join(srcDir, entry.name);
    const dstPath = path.join(dstDir, entry.name);
    if (filterFn && !filterFn(srcPath, entry)) {
      continue;
    }
    if (entry.isDirectory()) {
      copyFilteredDir(srcPath, dstPath, filterFn);
    } else if (entry.isSymbolicLink()) {
      const target = fs.realpathSync(srcPath);
      const stat = fs.statSync(target);
      if (stat.isDirectory()) {
        copyFilteredDir(target, dstPath, filterFn);
      } else {
        fs.copyFileSync(target, dstPath);
      }
    } else {
      fs.copyFileSync(srcPath, dstPath);
    }
  }
}

function main() {
  if (!fs.existsSync(ELECTRON_DIST_DIR)) {
    throw new Error(`Electron dist directory not found: ${ELECTRON_DIST_DIR}`);
  }
  const distDir = path.join(ROOT_DIR, 'dist');
  if (!fs.existsSync(path.join(distDir, 'index.html'))) {
    throw new Error('dist/index.html not found. Run "npm.cmd run build" before packaging Electron.');
  }

  console.log('[package:electron] Cleaning output directory...');
  fs.rmSync(OUT_DIR, { recursive: true, force: true });
  fs.mkdirSync(OUT_DIR, { recursive: true });

  console.log('[package:electron] Copying Electron runtime...');
  copyFilteredDir(ELECTRON_DIST_DIR, OUT_DIR, (_srcPath, entry) => {
    // Exclude Electron default_app.asar so our resources/app takes precedence cleanly
    if (entry.name === 'default_app.asar') return false;
    return true;
  });

  const electronExe = path.join(OUT_DIR, 'electron.exe');
  const targetExe = path.join(OUT_DIR, 'PostChatClick.exe');
  if (!fs.existsSync(electronExe)) {
    throw new Error(`electron.exe missing in copied runtime: ${electronExe}`);
  }
  fs.renameSync(electronExe, targetExe);

  console.log('[package:electron] Assembling resources/app...');
  fs.mkdirSync(APP_DIR, { recursive: true });

  copyFilteredDir(distDir, path.join(APP_DIR, 'dist'));
  copyFilteredDir(path.join(ROOT_DIR, 'electron'), path.join(APP_DIR, 'electron'));
  copyFilteredDir(path.join(ROOT_DIR, 'public'), path.join(APP_DIR, 'public'));
  copyFilteredDir(path.join(ROOT_DIR, 'server'), path.join(APP_DIR, 'server'), (_srcPath, entry) => {
    if (entry.name === 'data.json' || entry.name === '.env' || entry.name.endsWith('.tmp')) {
      return false;
    }
    return true;
  });
  fs.copyFileSync(path.join(ROOT_DIR, 'package.json'), path.join(APP_DIR, 'package.json'));

  console.log('[package:electron] Resolving server runtime dependencies...');
  const runtimePackages = collectRuntimeDeps(SERVER_ROOT_DEPS);
  const appNodeModules = path.join(APP_DIR, 'node_modules');
  for (const pkg of runtimePackages) {
    const destPkgDir = path.join(appNodeModules, pkg.relNodeModulesPath);
    // Avoid copying nested node_modules inside a package twice unless directly resolved
    copyFilteredDir(pkg.srcDir, destPkgDir, (_srcPath, entry) => entry.name !== 'node_modules');
  }

  const exeSizeMb = (fs.statSync(targetExe).size / (1024 * 1024)).toFixed(2);
  console.log('');
  console.log('[package:electron] Packaging complete!');
  console.log(`  Output folder : ${OUT_DIR}`);
  console.log(`  Executable    : ${targetExe} (${exeSizeMb} MB)`);
  console.log(`  Runtime pkgs  : ${runtimePackages.length} packages (${SERVER_ROOT_DEPS.join(', ')} + transitive deps)`);
  console.log('  Excluded      : server/data.json, .env, @capacitor/*, react, vite, electron, typescript');
}

main();
