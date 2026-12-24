import { useCallback, useEffect, useState } from 'react';
import { Bookmark, Bot, Check, ChevronDown, ChevronUp, Coins, Copy, Flame, Heart, MessageCircle, Newspaper, Send, Sparkles, Trash2, Trophy, Zap } from 'lucide-react';
import type { ApiSettings } from './ApiHubModal';
import type { MascotState } from '../types';
import { MASCOT_MOODS, MASCOT_PETS, MoodMascot } from './MoodMascot';
import { getAuthHeaders } from '../utils/notifications';

interface Props {
  apiSettings: ApiSettings;
  serverAiReady?: boolean;
  username?: string;
  onOpenApiHub: () => void;
  onShareToChat?: (text: string) => void;
  onShareToFeed?: (text: string) => void;
}

interface PetCompanionData {
  pet: MascotState['pet'];
  mood: MascotState['mood'];
  affection: number;
  energy: number;
  lastInteractionAt: string | null;
  lastLine: string;
}

interface PetResponse {
  username: string;
  pet: PetCompanionData;
  economy: { points: number; streak: number };
  battlePassTier: number;
  mode?: string;
}

const PET_DISPLAY_NAMES: Record<string, string> = {
  cat: 'Mèo Cyber',
  dog: 'Cún Bông',
  fox: 'Cáo Lửa',
  dragon: 'Rồng Nhỏ',
  bunny: 'Thỏ Neon',
  owl: 'Cú Đêm',
  panda: 'Gấu Trúc',
  capybara: 'Capybara Chill',
  penguin: 'Cánh Cụt',
};

interface AiMsg {
  role: 'user' | 'assistant';
  content: string;
}

const PROVIDER_MODELS: Record<string, { label: string; models: string[] }> = {
  google: { label: '🌐 Google Gemini', models: ['gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-2.5-pro'] },
  openai: { label: '🤖 OpenAI', models: ['gpt-4o-mini', 'gpt-4o'] },
  groq: { label: '⚡ Groq', models: ['llama-3.3-70b-versatile', 'mixtral-8x7b-32768'] },
  ollama: { label: '🖥️ Ollama (Local)', models: ['llama3.2', 'qwen2.5'] },
};

const PERSONAS = [
  { id: 'general', label: '🤖 Trợ lý chung', prompt: 'Bạn là trợ lý AI thông minh, thân thiện trong ứng dụng Post Chat Click. Trả lời bằng tiếng Việt ngắn gọn, rõ ràng.' },
  { id: 'gamer', label: '🎮 Huấn luyện viên Game', prompt: 'Bạn là chuyên gia chơi game, hiểu biết về tối ưu hóa, mẹo leo rank, và treo ứng dụng an toàn. Trả lời bằng tiếng Việt.' },
  { id: 'creator', label: '✍️ Sáng tạo nội dung', prompt: 'Bạn là chuyên gia viết status, kịch bản YouTube và nội dung mạng xã hội thu hút. Trả lời bằng tiếng Việt.' },
];

const QUICK_PROMPTS = [
  'Gợi ý cấu hình Auto Click an toàn khi treo ứng dụng',
  'Viết 1 status hay để đăng lên bảng tin',
  'Tóm tắt ý tưởng app Post Chat Click bằng 3 gạch đầu dòng',
];

export function AiChatTab({ apiSettings, serverAiReady, username: usernameProp, onOpenApiHub, onShareToChat, onShareToFeed }: Props) {
  const [messages, setMessages] = useState<AiMsg[]>([
    {
      role: 'assistant',
      content: 'Xin chào! Mình hỗ trợ nhiều AI API: Google Gemini, OpenAI, Groq, và Ollama Local. Bạn có thể chọn nhà cung cấp ở thanh trên hoặc mở API Hub để gắn key.',
    },
  ]);
  const [input, setInput] = useState('');
  const [provider, setProvider] = useState<'google' | 'openai' | 'groq' | 'ollama'>('google');
  const [model, setModel] = useState('gemini-3.5-flash-lite');
  const [personaId, setPersonaId] = useState('general');
  const [loading, setLoading] = useState(false);
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);

  // R4: AI Pet Companion state
  const [resolvedUsername, setResolvedUsername] = useState<string>(() => {
    if (usernameProp) return usernameProp;
    try {
      return apiSettings.guestName || localStorage.getItem('omni_user') || 'Player1';
    } catch {
      return apiSettings.guestName || 'Player1';
    }
  });
  const [petExpanded, setPetExpanded] = useState(true);
  const [petData, setPetData] = useState<PetCompanionData>({
    pet: 'cat',
    mood: 'happy',
    affection: 50,
    energy: 80,
    lastInteractionAt: null,
    lastLine: '',
  });
  const [petEconomy, setPetEconomy] = useState<{ points: number; streak: number }>({ points: 0, streak: 0 });
  const [battlePassTier, setBattlePassTier] = useState<number>(1);
  const [petReply, setPetReply] = useState('');
  const [petAskInput, setPetAskInput] = useState('');
  const [petBusy, setPetBusy] = useState(false);
  const [petError, setPetError] = useState('');

  const activeUsername = usernameProp || resolvedUsername;

  useEffect(() => {
    if (usernameProp) {
      setResolvedUsername(usernameProp);
      return;
    }
    let cancelled = false;
    let hasToken = false;
    try {
      hasToken = Boolean(localStorage.getItem('omni_token'));
    } catch {
      hasToken = false;
    }
    if (!hasToken) {
      setResolvedUsername(apiSettings.guestName || 'Player1');
      return;
    }
    fetch(`${apiSettings.serverUrl}/api/auth/me`, { headers: getAuthHeaders(false) })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!cancelled && data?.user?.username) {
          setResolvedUsername(data.user.username);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [usernameProp, apiSettings.serverUrl, apiSettings.guestName]);

  const fetchPetState = useCallback(async () => {
    if (!activeUsername) return;
    try {
      const res = await fetch(
        `${apiSettings.serverUrl}/api/ai/pet?username=${encodeURIComponent(activeUsername)}`,
        { headers: getAuthHeaders(false) }
      );
      if (!res.ok) return;
      const data: PetResponse = await res.json();
      if (data?.pet) {
        setPetData(data.pet);
        if (data.pet.lastLine) setPetReply(data.pet.lastLine);
      }
      if (data?.economy) setPetEconomy(data.economy);
      if (typeof data?.battlePassTier === 'number') setBattlePassTier(data.battlePassTier);
    } catch {
      // ignore offline error
    }
  }, [apiSettings.serverUrl, activeUsername]);

  useEffect(() => {
    void fetchPetState();
  }, [fetchPetState]);

  const changeProvider = (next: 'google' | 'openai' | 'groq' | 'ollama') => {
    setProvider(next);
    setModel(PROVIDER_MODELS[next].models[0]);
  };

  const getActiveKey = () => {
    if (provider === 'google') return apiSettings.googleApiKey;
    if (provider === 'openai') return apiSettings.openaiApiKey;
    if (provider === 'groq') return apiSettings.groqApiKey;
    return '';
  };

  const sendToAi = async (textOverride?: string) => {
    const text = (textOverride ?? input).trim();
    if (!text || loading) return;

    const nextMessages: AiMsg[] = [...messages, { role: 'user', content: text }];
    setMessages(nextMessages);
    if (!textOverride) setInput('');
    setLoading(true);

    const persona = PERSONAS.find((p) => p.id === personaId);

    try {
      const res = await fetch(`${apiSettings.serverUrl}/api/ai/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider,
          messages: nextMessages,
          apiKey: getActiveKey(),
          model,
          baseUrl: provider === 'ollama' ? apiSettings.ollamaUrl : undefined,
          systemPrompt: persona?.prompt,
        }),
      });
      const data = await res.json();
      setMessages([
        ...nextMessages,
        { role: 'assistant', content: data.reply || data.error || 'Không có phản hồi.' },
      ]);
    } catch {
      setMessages([
        ...nextMessages,
        { role: 'assistant', content: '⚠️ Không kết nối được tới server backend (cổng 3001).' },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const copyMsg = (idx: number, text: string) => {
    navigator.clipboard?.writeText(text);
    setCopiedIdx(idx);
    setTimeout(() => setCopiedIdx(null), 1500);
  };

  const interactWithPet = async (action: 'pet' | 'play' | 'cheer' | 'ask', customMessage?: string) => {
    if (petBusy) return;
    const msg = (customMessage ?? '').trim();
    if (action === 'ask' && !msg) return;
    setPetBusy(true);
    setPetError('');
    try {
      const res = await fetch(`${apiSettings.serverUrl}/api/ai/pet/interact`, {
        method: 'POST',
        headers: getAuthHeaders(true),
        body: JSON.stringify({
          username: activeUsername,
          action,
          ...(msg ? { message: msg.slice(0, 500) } : {}),
          provider,
          apiKey: getActiveKey(),
          model,
          baseUrl: provider === 'ollama' ? apiSettings.ollamaUrl : undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setPetError(data.error || 'Không thể tương tác với thú cưng AI.');
        return;
      }
      if (data?.pet) {
        setPetData(data.pet);
      } else {
        setPetData((prev) => ({
          ...prev,
          mood: data.mood || prev.mood,
          affection: typeof data.affection === 'number' ? data.affection : prev.affection,
          energy: typeof data.energy === 'number' ? data.energy : prev.energy,
          lastLine: data.reply || prev.lastLine,
        }));
      }
      if (data?.reply) setPetReply(data.reply);
      if (action === 'ask') setPetAskInput('');
    } catch {
      setPetError('Lỗi kết nối khi tương tác với thú cưng AI.');
    } finally {
      setPetBusy(false);
    }
  };

  const petDisplayName =
    MASCOT_PETS.find((p) => p.id === petData.pet)?.label ||
    PET_DISPLAY_NAMES[petData.pet] ||
    `Bé ${petData.pet}`;
  const moodDisplay = MASCOT_MOODS.find((m) => m.id === petData.mood) || MASCOT_MOODS[0];

  return (
    <div style={{ width: '100%', maxWidth: 860, minWidth: 0, margin: '0 auto', minHeight: 'calc(100vh - 140px)', display: 'flex', flexDirection: 'column', gap: 10 }}>
      {/* Interactive AI Pet Companion Panel */}
      <div
        className="card"
        style={{
          background: 'linear-gradient(135deg, rgba(99, 102, 241, 0.14), rgba(236, 72, 153, 0.08))',
          border: '1px solid rgba(139, 92, 246, 0.35)',
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
          minWidth: 0,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <MoodMascot mascot={{ pet: petData.pet, mood: petData.mood }} size={44} />
            <div style={{ minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <strong style={{ fontSize: 14.5 }}>{petDisplayName}</strong>
                <span className="badge" style={{ background: moodDisplay.badgeBg, color: '#fff', fontSize: 10.5 }}>
                  {moodDisplay.label}
                </span>
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 2 }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                  <Coins size={12} color="#facc15" /> {petEconomy.points} Xu
                </span>
                <span>🔥 Streak {petEconomy.streak} ngày</span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                  <Trophy size={11} color="#fbbf24" /> Battle Pass Bậc {battlePassTier}
                </span>
              </div>
            </div>
          </div>

          <button
            className="ghost-btn"
            style={{ padding: '4px 8px', fontSize: 12 }}
            onClick={() => setPetExpanded((v) => !v)}
            aria-label={petExpanded ? 'Thu gọn Thú cưng AI' : 'Mở rộng Thú cưng AI'}
          >
            {petExpanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
            {petExpanded ? 'Thu gọn' : 'Mở Pet'}
          </button>
        </div>

        {petExpanded && (
          <>
            {/* Affection & Energy Progress Bars */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5 }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#f472b6', fontWeight: 600 }}>
                    <Heart size={12} /> Thiện cảm
                  </span>
                  <span>{petData.affection}/100</span>
                </div>
                <div style={{ height: 7, borderRadius: 99, background: 'rgba(255,255,255,0.1)', overflow: 'hidden' }}>
                  <div
                    style={{
                      width: `${Math.max(0, Math.min(100, petData.affection))}%`,
                      height: '100%',
                      background: 'linear-gradient(90deg, #ec4899, #f43f5e)',
                      transition: 'width 0.25s ease',
                    }}
                  />
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5 }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#38bdf8', fontWeight: 600 }}>
                    <Zap size={12} /> Năng lượng
                  </span>
                  <span>{petData.energy}/100</span>
                </div>
                <div style={{ height: 7, borderRadius: 99, background: 'rgba(255,255,255,0.1)', overflow: 'hidden' }}>
                  <div
                    style={{
                      width: `${Math.max(0, Math.min(100, petData.energy))}%`,
                      height: '100%',
                      background: 'linear-gradient(90deg, #0ea5e9, #22c55e)',
                      transition: 'width 0.25s ease',
                    }}
                  />
                </div>
              </div>
            </div>

            {/* Companion Reply Line */}
            {(petReply || petData.lastLine) && (
              <div
                style={{
                  background: 'var(--bg-input)',
                  border: '1px solid var(--border)',
                  borderRadius: 10,
                  padding: '8px 10px',
                  fontSize: 12.5,
                  lineHeight: 1.45,
                  wordBreak: 'break-word',
                }}
              >
                💬 {petReply || petData.lastLine}
              </div>
            )}

            {petError && <div className="badge badge-red" style={{ fontSize: 12 }}>⚠️ {petError}</div>}

            {/* Quick Interactions & Custom Ask */}
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
              <button
                className="btn btn-secondary"
                style={{ padding: '5px 10px', fontSize: 12 }}
                disabled={petBusy}
                onClick={() => void interactWithPet('pet')}
              >
                <Heart size={13} color="#f472b6" /> Vuốt ve
              </button>
              <button
                className="btn btn-secondary"
                style={{ padding: '5px 10px', fontSize: 12 }}
                disabled={petBusy}
                onClick={() => void interactWithPet('play')}
              >
                <Sparkles size={13} color="#facc15" /> Chơi đùa
              </button>
              <button
                className="btn btn-secondary"
                style={{ padding: '5px 10px', fontSize: 12 }}
                disabled={petBusy}
                onClick={() => void interactWithPet('cheer')}
              >
                <Flame size={13} color="#fb923c" /> Cổ vũ
              </button>

              <div style={{ display: 'flex', gap: 6, flex: '1 1 200px', minWidth: 0 }}>
                <input
                  className="input"
                  style={{ padding: '6px 10px', fontSize: 12.5, minWidth: 0 }}
                  placeholder="Nhắn với thú cưng AI..."
                  maxLength={500}
                  value={petAskInput}
                  onChange={(e) => setPetAskInput(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && void interactWithPet('ask', petAskInput)}
                />
                <button
                  className="btn"
                  style={{ padding: '6px 11px', fontSize: 12, flexShrink: 0 }}
                  disabled={petBusy || !petAskInput.trim()}
                  onClick={() => void interactWithPet('ask', petAskInput)}
                >
                  <Send size={13} /> Hỏi Pet
                </button>
              </div>
            </div>
          </>
        )}
      </div>

      <div className="card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Bot size={22} color="#a5b4fc" />
          <div>
            <div style={{ fontWeight: 700 }}>Trợ lý AI Đa Nền Tảng</div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              {getActiveKey() || (provider === 'google' && serverAiReady) || provider === 'ollama'
                ? `🟢 Đã sẵn sàng (${provider === 'google' && serverAiReady && !getActiveKey() ? 'Server AI Key' : provider.toUpperCase()})`
                : '🟡 Chế độ Demo · Gắn API Key trong Tài khoản & Cài đặt'}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', maxWidth: '100%' }}>
          <select className="select" style={{ width: 'auto', maxWidth: '100%', minWidth: 0 }} value={provider} onChange={(e) => changeProvider(e.target.value as any)}>
            {Object.entries(PROVIDER_MODELS).map(([k, v]) => (
              <option key={k} value={k}>{v.label}</option>
            ))}
          </select>
          <select className="select" style={{ width: 'auto', maxWidth: '100%', minWidth: 0 }} value={model} onChange={(e) => setModel(e.target.value)}>
            {PROVIDER_MODELS[provider].models.map((m) => (
              <option key={m} value={m}>{m}</option>
            ))}
          </select>
          <select className="select" style={{ width: 'auto', maxWidth: '100%', minWidth: 0 }} value={personaId} onChange={(e) => setPersonaId(e.target.value)}>
            {PERSONAS.map((p) => (
              <option key={p.id} value={p.id}>{p.label}</option>
            ))}
          </select>
          <button className="btn btn-secondary" onClick={onOpenApiHub}>
            🔑 API Hub
          </button>
          <button
            className="btn btn-secondary"
            aria-label="Làm mới cuộc trò chuyện AI"
            title="Làm mới cuộc trò chuyện"
            onClick={() => setMessages([{ role: 'assistant', content: 'Đã làm mới cuộc trò chuyện. Mình giúp gì được cho bạn?' }])}
          >
            <Trash2 size={14} />
          </button>
        </div>
      </div>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {QUICK_PROMPTS.map((q) => (
          <button key={q} className="btn btn-secondary" style={{ fontSize: 12 }} onClick={() => sendToAi(q)}>
            <Sparkles size={13} /> {q}
          </button>
        ))}
      </div>

      <div className="card" style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 12, minHeight: 280, minWidth: 0 }}>
        <div className="chat-messages" style={{ minHeight: 180 }}>
          {messages.map((m, idx) => (
            <div key={idx} className={`msg-bubble ${m.role === 'user' ? 'me' : ''}`} style={{ wordBreak: 'break-word', overflowWrap: 'anywhere' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11, opacity: 0.75, marginBottom: 4, gap: 12 }}>
                <span>{m.role === 'user' ? 'Bạn' : `🤖 ${model}`}</span>
                {m.role === 'assistant' && (
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    {onShareToChat && (
                      <button
                        aria-label="Gửi câu trả lời vào Chat"
                        title="Gửi vào Chat"
                        onClick={() => onShareToChat(m.content)}
                        style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 3 }}
                      >
                        <MessageCircle size={12} />
                      </button>
                    )}
                    {onShareToFeed && (
                      <button
                        aria-label="Đăng câu trả lời lên Feed"
                        title="Đăng lên Feed"
                        onClick={() => onShareToFeed(m.content)}
                        style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 3 }}
                      >
                        <Newspaper size={12} />
                      </button>
                    )}
                    <button
                      aria-label="Lưu vào Bộ sưu tập"
                      title="Lưu vào Bộ sưu tập"
                      onClick={async () => {
                        const token = localStorage.getItem('omni_token') || '';
                        if (!token) return;
                        await fetch(`${apiSettings.serverUrl}/api/workspace/collections`, {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                          body: JSON.stringify({
                            type: 'ai',
                            folder: 'Học tập',
                            title: `AI (${model})`,
                            content: m.content.slice(0, 500),
                          }),
                        });
                      }}
                      style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 3 }}
                    >
                      <Bookmark size={12} />
                    </button>
                    <button
                      aria-label="Sao chép câu trả lời"
                      title="Sao chép"
                      onClick={() => copyMsg(idx, m.content)}
                      style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 3 }}
                    >
                      {copiedIdx === idx ? <Check size={12} /> : <Copy size={12} />}
                    </button>
                  </div>
                )}
              </div>
              <div>{m.content}</div>
            </div>
          ))}
          {loading && <div className="msg-bubble">🤖 Đang suy nghĩ...</div>}
        </div>

        <div style={{ display: 'flex', gap: 8, minWidth: 0 }}>
          <input
            className="input"
            style={{ flex: 1, minWidth: 0 }}
            placeholder="Hỏi AI bất cứ điều gì..."
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && sendToAi()}
          />
          <button className="btn" style={{ flexShrink: 0 }} disabled={loading || !input.trim()} onClick={() => sendToAi()}>
            <Send size={15} /> Gửi
          </button>
        </div>
      </div>
    </div>
  );
}
