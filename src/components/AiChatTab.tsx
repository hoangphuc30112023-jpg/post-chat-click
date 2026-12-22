import { useState } from 'react';
import { Bot, Check, Copy, MessageCircle, Newspaper, Send, Sparkles, Trash2 } from 'lucide-react';
import type { ApiSettings } from './ApiHubModal';

interface Props {
  apiSettings: ApiSettings;
  serverAiReady?: boolean;
  onOpenApiHub: () => void;
  onShareToChat?: (text: string) => void;
  onShareToFeed?: (text: string) => void;
}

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
  { id: 'gamer', label: '🎮 Huấn luyện viên Game', prompt: 'Bạn là chuyên gia chơi game, hiểu biết về tối ưu hóa, mẹo leo rank, và treo game an toàn. Trả lời bằng tiếng Việt.' },
  { id: 'creator', label: '✍️ Sáng tạo nội dung', prompt: 'Bạn là chuyên gia viết status, kịch bản YouTube và nội dung mạng xã hội thu hút. Trả lời bằng tiếng Việt.' },
];

const QUICK_PROMPTS = [
  'Gợi ý cấu hình Auto Click an toàn khi treo game',
  'Viết 1 status hay để đăng lên bảng tin',
  'Tóm tắt ý tưởng app Post Chat Click bằng 3 gạch đầu dòng',
];

export function AiChatTab({ apiSettings, serverAiReady, onOpenApiHub, onShareToChat, onShareToFeed }: Props) {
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

  return (
    <div style={{ maxWidth: 860, margin: '0 auto', height: 'calc(100vh - 94px)', display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div className="card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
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

        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <select className="select" style={{ width: 'auto' }} value={provider} onChange={(e) => changeProvider(e.target.value as any)}>
            {Object.entries(PROVIDER_MODELS).map(([k, v]) => (
              <option key={k} value={k}>{v.label}</option>
            ))}
          </select>
          <select className="select" style={{ width: 'auto' }} value={model} onChange={(e) => setModel(e.target.value)}>
            {PROVIDER_MODELS[provider].models.map((m) => (
              <option key={m} value={m}>{m}</option>
            ))}
          </select>
          <select className="select" style={{ width: 'auto' }} value={personaId} onChange={(e) => setPersonaId(e.target.value)}>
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

      <div className="card" style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 12, minHeight: 0 }}>
        <div className="chat-messages">
          {messages.map((m, idx) => (
            <div key={idx} className={`msg-bubble ${m.role === 'user' ? 'me' : ''}`}>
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

        <div style={{ display: 'flex', gap: 8 }}>
          <input
            className="input"
            placeholder="Hỏi AI bất cứ điều gì..."
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && sendToAi()}
          />
          <button className="btn" disabled={loading} onClick={() => sendToAi()}>
            <Send size={15} /> Gửi
          </button>
        </div>
      </div>
    </div>
  );
}
