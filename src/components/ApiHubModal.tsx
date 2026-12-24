import { useState } from 'react';
import { Code2, KeyRound, Play, Send, Settings, Webhook } from 'lucide-react';

export interface ApiSettings {
  guestName: string;
  guestAvatar: string;
  serverUrl: string;
  googleApiKey: string;
  openaiApiKey: string;
  groqApiKey: string;
  ollamaUrl: string;
  discordWebhook: string;
  telegramToken: string;
  telegramChatId: string;
}

interface Props {
  settings: ApiSettings;
  isLoggedIn: boolean;
  isAdmin?: boolean;
  token?: string;
  serverAiReady?: boolean;
  onSave: (next: ApiSettings) => void;
  onClose: () => void;
}

const REST_ENDPOINTS = [
  { method: 'GET', path: '/api/health', desc: 'Kiểm tra trạng thái server' },
  { method: 'GET', path: '/api/stats', desc: 'Thống kê online, phòng chat, bài viết' },
  { method: 'GET', path: '/api/users', desc: 'Danh sách tài khoản & liên kết' },
  { method: 'GET', path: '/api/posts', desc: 'Lấy danh sách bài viết' },
  { method: 'GET', path: '/api/rooms', desc: 'Danh sách phòng chat' },
  { method: 'GET', path: '/api/messages/chung', desc: 'Lịch sử tin nhắn phòng #chung' },
  { method: 'POST', path: '/api/messages/:room', desc: 'Gửi tin nhắn từ bên ngoài vào phòng' },
  { method: 'GET', path: '/api/youtube/search?q=...', desc: 'Tìm video YouTube qua Google API' },
  { method: 'POST', path: '/api/ai/chat', desc: 'Chat AI (Google, OpenAI, Groq, Ollama)' },
  { method: 'POST', path: '/api/integrations/discord', desc: 'Đẩy thông báo qua Discord Webhook' },
  { method: 'POST', path: '/api/integrations/telegram', desc: 'Đẩy thông báo qua Telegram Bot' },
];

export function ApiHubModal({ settings, isLoggedIn, isAdmin, token, serverAiReady, onSave, onClose }: Props) {
  const [tab, setTab] = useState<'keys' | 'webhooks' | 'rest'>('keys');
  const [draft, setDraft] = useState<ApiSettings>(settings);
  const [testMsg, setTestMsg] = useState('');
  const [restOutput, setRestOutput] = useState('');

  const testGoogle = async () => {
    setTestMsg('Đang kiểm tra Google API...');
    try {
      const res = await fetch(`${draft.serverUrl}/api/google/test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ apiKey: draft.googleApiKey }),
      });
      const data = await res.json();
      setTestMsg(data.ok ? `✅ ${data.message}` : `❌ ${data.error}`);
    } catch {
      setTestMsg('❌ Không kết nối được server.');
    }
  };

  const testDiscord = async () => {
    setTestMsg('Đang gửi thử sang Discord...');
    try {
      const res = await fetch(`${draft.serverUrl}/api/integrations/discord`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          webhookUrl: draft.discordWebhook,
          content: '🚀 Test kết nối Discord Webhook từ **Post Chat Click** thành công!',
        }),
      });
      const data = await res.json();
      setTestMsg(data.ok ? `✅ ${data.message}` : `❌ ${data.error}`);
    } catch {
      setTestMsg('❌ Lỗi kết nối server.');
    }
  };

  const testTelegram = async () => {
    setTestMsg('Đang gửi thử sang Telegram...');
    try {
      const res = await fetch(`${draft.serverUrl}/api/integrations/telegram`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          botToken: draft.telegramToken,
          chatId: draft.telegramChatId,
          text: '🚀 Test kết nối Telegram Bot từ Post Chat Click thành công!',
        }),
      });
      const data = await res.json();
      setTestMsg(data.ok ? `✅ ${data.message}` : `❌ ${data.error}`);
    } catch {
      setTestMsg('❌ Lỗi kết nối server.');
    }
  };

  const testGetEndpoint = async (path: string) => {
    setRestOutput('Đang gọi API...');
    try {
      const res = await fetch(`${draft.serverUrl}${path}`);
      const data = await res.json();
      setRestOutput(JSON.stringify(data, null, 2));
    } catch (err: any) {
      setRestOutput(`Lỗi: ${err.message}`);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" style={{ width: 640, maxHeight: '90vh', overflowY: 'auto' }} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ fontWeight: 700, fontSize: 17, display: 'flex', alignItems: 'center', gap: 8 }}>
            <Settings size={18} color="#a5b4fc" /> API Hub & Cài đặt
          </div>
          <button className="btn btn-secondary" onClick={onClose}>
            Đóng
          </button>
        </div>

        <div style={{ display: 'flex', gap: 8 }}>
          <button className={`btn ${tab === 'keys' ? '' : 'btn-secondary'}`} onClick={() => setTab('keys')}>
            <KeyRound size={14} /> AI & Google API
          </button>
          <button className={`btn ${tab === 'webhooks' ? '' : 'btn-secondary'}`} onClick={() => setTab('webhooks')}>
            <Webhook size={14} /> Discord & Telegram API
          </button>
          <button className={`btn ${tab === 'rest' ? '' : 'btn-secondary'}`} onClick={() => setTab('rest')}>
            <Code2 size={14} /> Post Chat Click REST API
          </button>
        </div>

        {testMsg && <div className="badge" style={{ padding: '8px 12px', borderRadius: 8 }}>{testMsg}</div>}
        {serverAiReady && (
          <div className="badge badge-green" style={{ padding: '8px 12px', borderRadius: 8 }}>
            🟢 Server đã lưu sẵn API Key vĩnh viễn — cập nhật app không bị mất!
          </div>
        )}
        {!isAdmin && (
          <div className="badge" style={{ padding: '8px 12px', borderRadius: 8 }}>
            Lưu cài đặt cá nhân trên trình duyệt; cập nhật API Key máy chủ yêu cầu quyền Admin.
          </div>
        )}

        {tab === 'keys' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {!isLoggedIn && (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 120px', gap: 8 }}>
                <div>
                  <label style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Tên hiển thị (Khách)</label>
                  <input className="input" value={draft.guestName} onChange={(e) => setDraft({ ...draft, guestName: e.target.value })} />
                </div>
                <div>
                  <label style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Avatar</label>
                  <input className="input" value={draft.guestAvatar} onChange={(e) => setDraft({ ...draft, guestAvatar: e.target.value })} />
                </div>
              </div>
            )}

            <div>
              <label style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Server Backend URL</label>
              <input className="input" value={draft.serverUrl} onChange={(e) => setDraft({ ...draft, serverUrl: e.target.value })} />
            </div>

            <div>
              <label style={{ fontSize: 12, color: 'var(--text-secondary)' }}>🌐 Google API Key (Gemini AI + YouTube Search)</label>
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  type="password"
                  className="input"
                  placeholder="AIza..."
                  value={draft.googleApiKey}
                  onChange={(e) => setDraft({ ...draft, googleApiKey: e.target.value })}
                />
                <button className="btn btn-secondary" style={{ whiteSpace: 'nowrap' }} onClick={testGoogle}>Kiểm tra</button>
              </div>
            </div>

            <div>
              <label style={{ fontSize: 12, color: 'var(--text-secondary)' }}>🤖 OpenAI API Key (ChatGPT / GPT-4o)</label>
              <input
                type="password"
                className="input"
                placeholder="sk-..."
                value={draft.openaiApiKey}
                onChange={(e) => setDraft({ ...draft, openaiApiKey: e.target.value })}
              />
            </div>

            <div>
              <label style={{ fontSize: 12, color: 'var(--text-secondary)' }}>⚡ Groq API Key (Llama 3 miễn phí tốc độ cao)</label>
              <input
                type="password"
                className="input"
                placeholder="gsk_..."
                value={draft.groqApiKey}
                onChange={(e) => setDraft({ ...draft, groqApiKey: e.target.value })}
              />
            </div>

            <div>
              <label style={{ fontSize: 12, color: 'var(--text-secondary)' }}>🖥️ Ollama Local Endpoint (Chạy AI offline trên máy)</label>
              <input
                className="input"
                placeholder="http://localhost:11434/v1/chat/completions"
                value={draft.ollamaUrl}
                onChange={(e) => setDraft({ ...draft, ollamaUrl: e.target.value })}
              />
            </div>
          </div>
        )}

        {tab === 'webhooks' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div>
              <label style={{ fontSize: 12, color: 'var(--text-secondary)' }}>💬 Discord Webhook URL</label>
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  className="input"
                  placeholder="https://discord.com/api/webhooks/..."
                  value={draft.discordWebhook}
                  onChange={(e) => setDraft({ ...draft, discordWebhook: e.target.value })}
                />
                <button className="btn btn-secondary" onClick={testDiscord}>
                  <Send size={13} /> Gửi thử
                </button>
              </div>
            </div>

            <div>
              <label style={{ fontSize: 12, color: 'var(--text-secondary)' }}>✈️ Telegram Bot Token</label>
              <input
                type="password"
                className="input"
                placeholder="123456:ABC-DEF..."
                value={draft.telegramToken}
                onChange={(e) => setDraft({ ...draft, telegramToken: e.target.value })}
              />
            </div>

            <div>
              <label style={{ fontSize: 12, color: 'var(--text-secondary)' }}>✈️ Telegram Chat ID</label>
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  className="input"
                  placeholder="-100123456789"
                  value={draft.telegramChatId}
                  onChange={(e) => setDraft({ ...draft, telegramChatId: e.target.value })}
                />
                <button className="btn btn-secondary" onClick={testTelegram}>
                  <Send size={13} /> Gửi thử
                </button>
              </div>
            </div>
          </div>
        )}

        {tab === 'rest' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              Các API mở của Post Chat Click (có thể gọi từ Android, Python, hoặc script Auto Click bên ngoài):
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 240, overflowY: 'auto' }}>
              {REST_ENDPOINTS.map((ep) => (
                <div
                  key={ep.path}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    background: 'var(--bg-input)',
                    border: '1px solid var(--border)',
                    borderRadius: 8,
                    padding: '7px 10px',
                    fontSize: 12,
                  }}
                >
                  <div>
                    <span className="badge" style={{ marginRight: 6 }}>{ep.method}</span>
                    <code>{ep.path}</code>
                    <span style={{ color: 'var(--text-secondary)', marginLeft: 8 }}>— {ep.desc}</span>
                  </div>
                  {ep.method === 'GET' && !ep.path.includes('?') && (
                    <button className="btn btn-secondary" style={{ padding: '4px 8px', fontSize: 11 }} onClick={() => testGetEndpoint(ep.path)}>
                      <Play size={11} /> Test
                    </button>
                  )}
                </div>
              ))}
            </div>
            {restOutput && (
              <pre
                style={{
                  background: '#020617',
                  border: '1px solid var(--border)',
                  borderRadius: 8,
                  padding: 10,
                  fontSize: 11,
                  maxHeight: 160,
                  overflow: 'auto',
                  color: '#a5b4fc',
                }}
              >
                {restOutput}
              </pre>
            )}
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 6 }}>
          <button className="btn btn-secondary" onClick={onClose}>Hủy</button>
          <button
            className="btn"
            onClick={async () => {
              const authToken = token || localStorage.getItem('omni_token') || '';
              const headers: Record<string, string> = { 'Content-Type': 'application/json' };
              if (authToken) headers.Authorization = `Bearer ${authToken}`;
              try {
                const res = await fetch(`${draft.serverUrl}/api/config/keys`, {
                  method: 'POST',
                  headers,
                  body: JSON.stringify({
                    googleApiKey: draft.googleApiKey,
                    openaiApiKey: draft.openaiApiKey,
                    groqApiKey: draft.groqApiKey,
                  }),
                });
                const data = await res.json().catch(() => ({}));
                onSave(draft);
                if (!res.ok) {
                  setTestMsg(`ℹ️ Đã lưu cài đặt cá nhân trên thiết bị. Server: ${data.error || 'Chỉ Admin mới cập nhật được API Key máy chủ.'}`);
                  return;
                }
                onClose();
              } catch {
                onSave(draft);
                onClose();
              }
            }}
          >
            Lưu vĩnh viễn cho toàn hệ thống
          </button>
        </div>
      </div>
    </div>
  );
}
