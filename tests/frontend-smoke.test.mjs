import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const TMP_DIR = 'E:\\.tmp';
fs.mkdirSync(TMP_DIR, { recursive: true });
process.env.TEMP = TMP_DIR;
process.env.TMP = TMP_DIR;
const require = createRequire(import.meta.url);
const esbuild = require(path.join(ROOT_DIR, 'node_modules', 'esbuild'));

describe('OmniHub Frontend Smoke Checks', () => {
  it('bundles src/main.tsx cleanly with esbuild (zero errors)', async () => {
    const result = await esbuild.build({
      entryPoints: [path.join(ROOT_DIR, 'src', 'main.tsx')],
      outdir: path.join(TMP_DIR, 'esbuild-smoke-out'),
      bundle: true,
      write: false,
      format: 'esm',
      platform: 'browser',
      jsx: 'automatic',
      logLevel: 'silent',
      loader: {
        '.png': 'dataurl',
        '.jpg': 'dataurl',
        '.svg': 'dataurl',
      },
    });
    assert.equal(result.errors.length, 0);
    assert.ok(result.outputFiles.length >= 1);
    const jsOut = result.outputFiles.find((f) => f.path.endsWith('.js'));
    assert.ok(jsOut && jsOut.contents.byteLength > 50_000);
  });

  it('validates public/sw.js syntax with node --check', () => {
    const swPath = path.join(ROOT_DIR, 'public', 'sw.js');
    assert.ok(fs.existsSync(swPath), 'public/sw.js must exist');
    execFileSync(process.execPath, ['--check', swPath], { stdio: 'pipe' });
  });

  it('smoke-renders core React components via react-dom/server', async () => {
    fs.mkdirSync(TMP_DIR, { recursive: true });
    const outFile = path.join(TMP_DIR, `ssr-smoke-${process.pid}.cjs`);

    const ssrSource = `
      const React = require('react');
      const { renderToStaticMarkup } = require('react-dom/server');

      if (!globalThis.localStorage) {
        const mem = new Map();
        globalThis.localStorage = {
          getItem: (k) => (mem.has(k) ? mem.get(k) : null),
          setItem: (k, v) => mem.set(k, String(v)),
          removeItem: (k) => mem.delete(k),
        };
      }
      if (!globalThis.window) {
        globalThis.window = {
          location: { protocol: 'http:', hostname: 'localhost', port: '3001', origin: 'http://localhost:3001', pathname: '/', search: '', hash: '' },
          addEventListener: () => {},
          removeEventListener: () => {},
          setTimeout,
          clearTimeout,
          setInterval,
          clearInterval,
        };
      }

      const { AuthGate } = require('./src/components/AuthGate.tsx');
      const { AvatarView } = require('./src/components/AvatarView.tsx');
      const { ErrorBoundary } = require('./src/components/ErrorBoundary.tsx');
      const { GamesTab } = require('./src/components/GamesTab.tsx');
      const { ReelsPanel } = require('./src/components/ReelsPanel.tsx');
      const { BattlePassPanel } = require('./src/components/BattlePassPanel.tsx');
      const { SmartReminderBanner } = require('./src/components/SmartReminderBanner.tsx');
      const { KaraokePanel } = require('./src/components/KaraokePanel.tsx');
      const { MarketplacePanel } = require('./src/components/MarketplacePanel.tsx');

      const dummySocket = {
        id: 'ssr-sock',
        connected: false,
        on: () => {},
        off: () => {},
        emit: () => {},
      };

      const authHtml = renderToStaticMarkup(
        React.createElement(AuthGate, {
          serverUrl: 'http://localhost:3001',
          lang: 'vi',
          onChangeLang: () => {},
          onAuthSuccess: () => {},
          onGuestLogin: () => {},
        })
      );
      if (!authHtml.includes('Post Chat Click')) throw new Error('AuthGate SSR output missing title');

      const avatarHtml = renderToStaticMarkup(
        React.createElement(AvatarView, { avatar: '', name: 'Alice', size: 32, frameId: 'frame-neon' })
      );
      if (!avatarHtml.includes('A')) throw new Error('AvatarView SSR output missing initial');

      const errHtml = renderToStaticMarkup(
        React.createElement(ErrorBoundary, { resetKey: 'test' }, React.createElement('span', null, 'OK_BOUNDARY'))
      );
      if (!errHtml.includes('OK_BOUNDARY')) throw new Error('ErrorBoundary SSR output missing child');

      const gamesHtml = renderToStaticMarkup(
        React.createElement(GamesTab, {
          serverUrl: 'http://localhost:3001',
          username: 'Alice',
          avatar: '',
          socket: dummySocket,
        })
      );
      if (!gamesHtml.includes('Caro')) throw new Error('GamesTab SSR output missing Caro');

      const reelsHtml = renderToStaticMarkup(
        React.createElement(ReelsPanel, {
          serverUrl: 'http://localhost:3001',
          username: 'Alice',
          avatar: '',
          socket: dummySocket,
        })
      );
      if (!reelsHtml) throw new Error('ReelsPanel SSR output empty');

      const bpHtml = renderToStaticMarkup(
        React.createElement(BattlePassPanel, {
          username: 'Alice',
          serverUrl: 'http://localhost:3001',
          userPoints: 200,
          socket: dummySocket,
          lang: 'vi',
        })
      );
      if (!bpHtml.includes('Battle Pass')) throw new Error('BattlePassPanel SSR output missing Battle Pass');

      const reminderHtml = renderToStaticMarkup(
        React.createElement(SmartReminderBanner, {
          username: 'Alice',
          serverUrl: 'http://localhost:3001',
          socket: dummySocket,
          activeTab: 'chat',
          onNavigateTab: () => {},
        })
      );
      if (typeof reminderHtml !== 'string') throw new Error('SmartReminderBanner SSR output invalid');

      const karaokeHtml = renderToStaticMarkup(
        React.createElement(KaraokePanel, {
          roomId: 'global',
          username: 'Alice',
          serverUrl: 'http://localhost:3001',
          socket: dummySocket,
        })
      );
      if (!karaokeHtml.includes('Karaoke')) throw new Error('KaraokePanel SSR output missing Karaoke');

      const marketHtml = renderToStaticMarkup(
        React.createElement(MarketplacePanel, {
          username: 'Alice',
          isRegistered: true,
          serverUrl: 'http://localhost:3001',
          userPoints: 200,
          socket: dummySocket,
        })
      );
      if (!marketHtml.includes('Chợ P2P')) throw new Error('MarketplacePanel SSR output missing Chợ P2P');

      console.log('SSR_SMOKE_OK');
    `;

    try {
      await esbuild.build({
        stdin: {
          contents: ssrSource,
          resolveDir: ROOT_DIR,
          loader: 'tsx',
        },
        bundle: true,
        platform: 'node',
        format: 'cjs',
        outfile: outFile,
        external: ['react', 'react-dom', 'react-dom/server', 'lucide-react', 'socket.io-client'],
        logLevel: 'silent',
      });

      const out = execFileSync(process.execPath, [outFile], {
        env: {
          ...process.env,
          TEMP: TMP_DIR,
          TMP: TMP_DIR,
          NODE_PATH: path.join(ROOT_DIR, 'node_modules'),
        },
        encoding: 'utf8',
      });
      assert.ok(out.includes('SSR_SMOKE_OK'));
    } finally {
      try {
        if (fs.existsSync(outFile)) fs.unlinkSync(outFile);
      } catch {
        // ignore
      }
    }
  });
});
