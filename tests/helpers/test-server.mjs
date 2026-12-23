import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const ROOT_DIR = path.resolve(__dirname, '..', '..');
export const TMP_DIR = 'E:\\.tmp';

export async function jsonFetch(url, options = {}) {
  const { headers = {}, body, ...rest } = options;
  const finalHeaders = { ...headers };
  let finalBody = body;
  if (body !== undefined && typeof body !== 'string' && !(body instanceof Buffer)) {
    finalHeaders['Content-Type'] = finalHeaders['Content-Type'] || 'application/json';
    finalBody = JSON.stringify(body);
  }
  const res = await fetch(url, { ...rest, headers: finalHeaders, body: finalBody });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: res.status, ok: res.ok, headers: res.headers, data };
}

function buildSeedStore() {
  const nowIso = new Date().toISOString();
  const expiresIso = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  return {
    secret: crypto.randomBytes(32).toString('hex'),
    users: [],
    rooms: ['chung', 'game', 'youtube'],
    friends: {},
    friendRequests: [],
    groups: [],
    follows: {},
    bookmarks: {},
    blocks: {},
    reports: [],
    pinnedMessages: {},
    gamification: {
      test_admin: { points: 200, streak: 1, lastCheckIn: '' },
      test_alice: { points: 200, streak: 1, lastCheckIn: '' },
      test_bob: { points: 200, streak: 1, lastCheckIn: '' },
    },
    cosmetics: {},
    quests: {},
    notes: {},
    mascots: {},
    stories: [
      {
        id: 'story-seed-1',
        author: 'test_alice',
        avatar: '👩',
        mediaUrl: '',
        text: 'Seeded 24h Story for tests',
        bgColor: '#1e3a8a',
        views: [],
        reactions: {},
        createdAt: nowIso,
        expiresAt: expiresIso,
      },
    ],
    reels: [
      {
        id: 'reel-seed-1',
        author: 'test_alice',
        avatar: '🎬',
        caption: 'Seeded Reel for tests',
        videoUrl: '',
        thumbnailUrl: `data:image/svg+xml;utf8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="540" height="960" viewBox="0 0 540 960"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#4f46e5"/><stop offset="100%" stop-color="#ec4899"/></linearGradient></defs><rect width="540" height="960" fill="url(#g)"/><text x="48" y="450" fill="#ffffff" font-family="Segoe UI, sans-serif" font-size="38" font-weight="700">OmniHub Test Reel</text></svg>')}`,
        musicTitle: 'Seeded Beat',
        likes: 0,
        likedBy: [],
        views: 1,
        comments: [],
        createdAt: nowIso,
      },
    ],
    gameStats: {},
    notifications: {},
    notificationPrefs: {},
    pushSubscriptions: {},
    vapidKeys: null,
    posts: [
      {
        id: 'post-seed-1',
        author: 'test_alice',
        avatar: '👩',
        badges: [],
        content: 'Seeded post from Alice',
        createdAt: nowIso,
        likes: 0,
        likedBy: [],
        reactions: {},
        comments: [],
      },
    ],
    messages: {
      chung: [
        {
          id: 'm-seed-1',
          room: 'chung',
          sender: 'Hệ thống',
          text: 'Seeded channel #chung ready',
          createdAt: nowIso,
        },
      ],
      game: [],
    },
  };
}

export async function startTestServer(options = {}) {
  const { seedUsers = true, env: extraEnv = {}, nodeArgs = [] } = options;
  fs.mkdirSync(TMP_DIR, { recursive: true });
  const suffix = `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const dataFile = path.join(TMP_DIR, `omnihub-test-${suffix}.json`);
  const envFile = path.join(TMP_DIR, `omnihub-test-${suffix}.env`);

  fs.writeFileSync(dataFile, JSON.stringify(buildSeedStore(), null, 2), 'utf8');

  const serverPath = path.join(ROOT_DIR, 'server', 'index.cjs');
  const child = spawn(process.execPath, [...nodeArgs, serverPath], {
    cwd: ROOT_DIR,
    env: {
      ...process.env,
      PORT: '0',
      SKIP_ENV_FILE: '1',
      SKIP_PG: '1',
      DATA_FILE: dataFile,
      ENV_FILE: envFile,
      ADMIN_EMAIL: '',
      ...extraEnv,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });

  let stdoutBuf = '';
  let stderrBuf = '';
  let closing = false;

  const port = await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      reject(new Error(`Timed out waiting for test server.\nSTDOUT:\n${stdoutBuf}\nSTDERR:\n${stderrBuf}`));
    }, 15000);

    const onStdout = (chunk) => {
      const text = chunk.toString();
      stdoutBuf += text;
      const match = stdoutBuf.match(/\[OmniHub Server\] running on http:\/\/localhost:(\d+)/);
      if (match) {
        clearTimeout(timeout);
        resolve(Number(match[1]));
      }
    };

    const onStderr = (chunk) => {
      stderrBuf += chunk.toString();
    };

    const onExit = (code) => {
      clearTimeout(timeout);
      if (!closing) {
        console.error(`[test-server] Unexpected exit code ${code}.\nSTDERR:\n${stderrBuf}`);
      }
      reject(new Error(`Test server exited early with code ${code}.\nSTDOUT:\n${stdoutBuf}\nSTDERR:\n${stderrBuf}`));
    };

    child.stdout.on('data', onStdout);
    child.stderr.on('data', onStderr);
    child.once('exit', onExit);
  });

  child.on('exit', (code) => {
    if (!closing && code !== 0) {
      console.error(`[test-server] Server crashed mid-test (code=${code}).\nSTDERR:\n${stderrBuf}`);
    }
  });

  const baseUrl = `http://127.0.0.1:${port}`;
  const tokens = {};
  const users = {};

  try {
    if (seedUsers) {
      const accounts = [
        { key: 'admin', username: 'test_admin', email: 'test_admin@omnihub.test', password: 'Password123!', avatar: '🛡️' },
        { key: 'alice', username: 'test_alice', email: 'test_alice@omnihub.test', password: 'Password123!', avatar: '👩' },
        { key: 'bob', username: 'test_bob', email: 'test_bob@omnihub.test', password: 'Password123!', avatar: '👨' },
      ];
      for (const acc of accounts) {
        let res = await jsonFetch(`${baseUrl}/api/auth/register`, {
          method: 'POST',
          body: {
            username: acc.username,
            email: acc.email,
            password: acc.password,
            avatar: acc.avatar,
          },
        });
        if (res.status >= 500) {
          await new Promise((r) => setTimeout(r, 200));
          res = await jsonFetch(`${baseUrl}/api/auth/register`, {
            method: 'POST',
            body: {
              username: acc.username,
              email: acc.email,
              password: acc.password,
              avatar: acc.avatar,
            },
          });
        }
        if (!res.ok || !res.data?.token) {
          throw new Error(`Failed to seed user ${acc.username}: ${res.status} ${JSON.stringify(res.data)}`);
        }
        tokens[acc.key] = res.data.token;
        users[acc.key] = res.data.user;
      }
    }
  } catch (err) {
    await close();
    throw err;
  }

  async function close() {
    closing = true;
    if (!child.killed && child.exitCode === null) {
      await new Promise((resolve) => {
        const timer = setTimeout(() => {
          try {
            child.kill('SIGKILL');
          } catch {
            try {
              child.kill();
            } catch {
              // ignore
            }
          }
          resolve();
        }, 1500);
        child.once('exit', () => {
          clearTimeout(timer);
          resolve();
        });
        try {
          child.kill();
        } catch {
          clearTimeout(timer);
          resolve();
        }
      });
    }

    for (const f of [dataFile, envFile]) {
      try {
        if (fs.existsSync(f)) fs.unlinkSync(f);
      } catch {
        // ignore
      }
    }
    try {
      const prefix = path.basename(dataFile);
      for (const name of fs.readdirSync(TMP_DIR)) {
        if (name.startsWith(prefix)) {
          fs.unlinkSync(path.join(TMP_DIR, name));
        }
      }
    } catch {
      // ignore
    }
  }

  return {
    baseUrl,
    port,
    dataFile,
    envFile,
    tokens,
    users,
    close,
  };
}
