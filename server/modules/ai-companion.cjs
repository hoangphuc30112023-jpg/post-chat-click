const dns = require('dns');
const net = require('net');

const SUPPORTED_LANGS = new Set(['vi', 'en', 'ja', 'ko', 'zh', 'fr', 'es']);
const VALID_MOODS = new Set(['happy', 'hyped', 'chill', 'sleepy', 'spicy']);
const VALID_ACTIONS = new Set(['pet', 'play', 'cheer', 'ask']);
const VALID_PETS = new Set(['cat', 'dog', 'fox', 'bunny', 'dragon', 'owl', 'panda', 'capybara', 'penguin']);

const STOPWORDS = new Set([
  // Vietnamese
  'và', 'là', 'của', 'có', 'không', 'được', 'cho', 'trong', 'với', 'này', 'đó', 'những', 'các',
  'một', 'hai', 'ba', 'đã', 'đang', 'sẽ', 'rồi', 'thì', 'mà', 'như', 'về', 'khi', 'nếu', 'vì',
  'tôi', 'bạn', 'mình', 'ta', 'họ', 'anh', 'em', 'chị', 'ơi', 'nhé', 'nha', 'ạ', 'đây', 'đấy',
  'cũng', 'rất', 'quá', 'lắm', 'nên', 'cần', 'phải', 'làm', 'gì', 'ai', 'nào', 'đâu', 'sao',
  'từ', 'tới', 'đến', 'ra', 'vào', 'lên', 'xuống', 'qua', 'lại', 'hết', 'chưa', 'vẫn', 'luôn',
  // English
  'the', 'a', 'an', 'and', 'or', 'but', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
  'to', 'of', 'in', 'on', 'at', 'for', 'with', 'from', 'by', 'about', 'as', 'into', 'like',
  'this', 'that', 'these', 'those', 'it', 'its', 'you', 'your', 'we', 'our', 'they', 'their',
  'i', 'me', 'my', 'he', 'she', 'his', 'her', 'have', 'has', 'had', 'do', 'does', 'did',
  'will', 'would', 'can', 'could', 'should', 'may', 'might', 'just', 'so', 'very', 'not', 'no',
  'yes', 'ok', 'okay', 'hi', 'hello', 'hey', 'lol', 'haha', 'hihi',
]);

// Concept-based multilingual phrase/word dictionary for deterministic offline translation
// Format: [en, vi, ja, ko, zh, fr, es]
const MULTILINGUAL_CONCEPTS = [
  ['good morning', 'chào buổi sáng', 'おはようございます', '좋은 아침이에요', '早上好', 'bonjour', 'buenos días'],
  ['good afternoon', 'chào buổi chiều', 'こんにちは', '안녕하세요', '下午好', 'bon après-midi', 'buenas tardes'],
  ['good evening', 'chào buổi tối', 'こんばんは', '좋은 저녁이에요', '晚上好', 'bonsoir', 'buenas noches'],
  ['good night', 'chúc ngủ ngon', 'おやすみなさい', '잘 자요', '晚安', 'bonne nuit', 'buenas noches'],
  ['how are you', 'bạn khỏe không', 'お元気ですか', '잘 지내세요', '你好吗', 'comment allez-vous', 'cómo estás'],
  ['thank you very much', 'cảm ơn bạn rất nhiều', '本当にありがとうございます', '정말 감사합니다', '非常感谢', 'merci beaucoup', 'muchas gracias'],
  ['thank you', 'cảm ơn', 'ありがとうございます', '감사합니다', '谢谢', 'merci', 'gracias'],
  ['thanks', 'cảm ơn', 'ありがとう', '고마워요', '谢谢', 'merci', 'gracias'],
  ['i love you', 'tôi yêu bạn', '愛しています', '사랑해요', '我爱你', 'je t\'aime', 'te quiero'],
  ['see you later', 'hẹn gặp lại', 'またね', '나중에 봐요', '回头见', 'à plus tard', 'hasta luego'],
  ['happy birthday', 'chúc mừng sinh nhật', 'お誕生日おめでとう', '생일 축하해요', '生日快乐', 'joyeux anniversaire', 'feliz cumpleaños'],
  ['excuse me', 'xin lỗi', 'すみません', '실례합니다', '打扰一下', 'excusez-moi', 'disculpe'],
  ['i am sorry', 'tôi xin lỗi', 'ごめんなさい', '미안해요', '对不起', 'je suis désolé', 'lo siento'],
  ['no problem', 'không có gì', '問題ありません', '문제없어요', '没问题', 'pas de problème', 'no hay problema'],
  ['let us go', 'đi thôi nào', '行きましょう', '갑시다', '我们走吧', 'allons-y', 'vamos'],
  ['let\'s play', 'chơi cùng nhau nhé', '一緒に遊びましょう', '같이 놀아요', '一起玩吧', 'jouons ensemble', 'juguemos juntos'],
  ['nice to meet you', 'rất vui được gặp bạn', 'はじめまして', '만나서 반갑습니다', '很高兴认识你', 'enchanté', 'mucho gusto'],
  ['what is your name', 'bạn tên là gì', 'お名前は何ですか', '이름이 뭐예요', '你叫什么名字', 'comment tu t\'appelles', 'cómo te llamas'],
  ['what time is it', 'mấy giờ rồi', '今何時ですか', '지금 몇 시예요', '几点了', 'quelle heure est-il', 'qué hora es'],
  ['where are you', 'bạn đang ở đâu', 'どこにいますか', '어디에 있어요', '你在哪里', 'où es-tu', 'dónde estás'],
  ['i understand', 'tôi hiểu rồi', 'わかりました', '이해했어요', '我明白了', 'j\'ai compris', 'entiendo'],
  ['i do not know', 'tôi không biết', 'わかりません', '잘 모르겠어요', '我不知道', 'je ne sais pas', 'no lo sé'],
  ['very good', 'rất tốt', 'とても良い', '아주 좋아요', '非常好', 'très bien', 'muy bien'],
  ['great job', 'làm tốt lắm', 'よくできました', '잘했어요', '做得好', 'beau travail', 'buen trabajo'],
  ['wait a moment', 'chờ một chút', 'ちょっと待ってください', '잠시만 기다려 주세요', '请稍等', 'attends un instant', 'espera un momento'],
  ['join the voice room', 'vào phòng thoại nhé', 'ボイスルームに参加しよう', '음성 방에 들어와요', '加入语音房吧', 'rejoins le salon vocal', 'únete a la sala de voz'],
  ['watch together', 'xem cùng nhau', '一緒に見よう', '같이 봐요', '一起看吧', 'regarder ensemble', 'ver juntos'],
  ['listen to music', 'nghe nhạc', '音楽を聴く', '음악을 듣다', '听音乐', 'écouter de la musique', 'escuchar música'],
  ['play game', 'chơi game', 'ゲームをする', '게임을 하다', '玩游戏', 'jouer à un jeu', 'jugar un juego'],
  ['check in', 'điểm danh', 'チェックイン', '출석 체크', '签到', 'enregistrement', 'registrarse'],
  ['hello', 'xin chào', 'こんにちは', '안녕하세요', '你好', 'bonjour', 'hola'],
  ['hi', 'chào', 'やあ', '안녕', '嗨', 'salut', 'hola'],
  ['goodbye', 'tạm biệt', 'さようなら', '안녕히 가세요', '再见', 'au revoir', 'adiós'],
  ['bye', 'tạm biệt', 'バイバイ', '잘 가', '拜拜', 'salut', 'adiós'],
  ['please', 'làm ơn', 'お願いします', '제발', '请', 's\'il vous plaît', 'por favor'],
  ['sorry', 'xin lỗi', 'ごめん', '미안', '抱歉', 'pardon', 'perdón'],
  ['yes', 'có', 'はい', '네', '是的', 'oui', 'sí'],
  ['no', 'không', 'いいえ', '아니요', '不', 'non', 'no'],
  ['today', 'hôm nay', '今日', '오늘', '今天', 'aujourd\'hui', 'hoy'],
  ['tomorrow', 'ngày mai', '明日', '내일', '明天', 'demain', 'mañana'],
  ['yesterday', 'hôm qua', '昨日', '어제', '昨天', 'hier', 'ayer'],
  ['now', 'bây giờ', '今', '지금', '现在', 'maintenant', 'ahora'],
  ['tonight', 'tối nay', '今夜', '오늘 밤', '今晚', 'ce soir', 'esta noche'],
  ['friend', 'bạn bè', '友達', '친구', '朋友', 'ami', 'amigo'],
  ['friends', 'những người bạn', '友達', '친구들', '朋友们', 'amis', 'amigos'],
  ['everyone', 'mọi người', 'みんな', '여러분', '大家', 'tout le monde', 'todos'],
  ['team', 'nhóm', 'チーム', '팀', '团队', 'équipe', 'equipo'],
  ['chat', 'trò chuyện', 'チャット', '채팅', '聊天', 'discussion', 'charlar'],
  ['message', 'tin nhắn', 'メッセージ', '메시지', '消息', 'message', 'mensaje'],
  ['post', 'bài viết', '投稿', '게시물', '帖子', 'publication', 'publicación'],
  ['music', 'âm nhạc', '音楽', '음악', '音乐', 'musique', 'música'],
  ['song', 'bài hát', '歌', '노래', '歌曲', 'chanson', 'canción'],
  ['video', 'video', 'ビデオ', '비디오', '视频', 'vidéo', 'video'],
  ['game', 'trò chơi', 'ゲーム', '게임', '游戏', 'jeu', 'juego'],
  ['win', 'thắng', '勝ち', '승리', '胜利', 'gagner', 'ganar'],
  ['happy', 'vui vẻ', '嬉しい', '행복해요', '开心', 'heureux', 'feliz'],
  ['awesome', 'tuyệt vời', 'すごい', '멋져요', '太棒了', 'génial', 'genial'],
  ['good', 'tốt', '良い', '좋아요', '好', 'bon', 'bueno'],
  ['great', 'tuyệt vời', '素晴らしい', '대단해요', '很棒', 'super', 'estupendo'],
  ['cool', 'ngầu', 'かっこいい', '멋지다', '酷', 'cool', 'genial'],
  ['fun', 'vui', '楽しい', '재미있어요', '好玩', 'amusant', 'divertido'],
  ['love', 'yêu', '愛', '사랑', '爱', 'amour', 'amor'],
  ['like', 'thích', '好き', '좋아하다', '喜欢', 'aimer', 'gustar'],
  ['help', 'giúp đỡ', '助けて', '도와주세요', '帮助', 'aide', 'ayuda'],
  ['question', 'câu hỏi', '質問', '질문', '问题', 'question', 'pregunta'],
  ['answer', 'câu trả lời', '答え', '답변', '回答', 'réponse', 'respuesta'],
  ['summary', 'tóm tắt', '要約', '요약', '摘要', 'résumé', 'resumen'],
  ['translate', 'dịch', '翻訳', '번역', '翻译', 'traduire', 'traducir'],
  ['meet', 'gặp gỡ', '会う', '만나다', '见面', 'rencontrer', 'reunirse'],
  ['meeting', 'cuộc họp', '会議', '회의', '会议', 'réunion', 'reunión'],
  ['schedule', 'lịch trình', 'スケジュール', '일정', '日程', 'programme', 'horario'],
  ['time', 'thời gian', '時間', '시간', '时间', 'temps', 'tiempo'],
  ['work', 'công việc', '仕事', '일', '工作', 'travail', 'trabajo'],
  ['study', 'học tập', '勉強', '공부', '学习', 'étudier', 'estudiar'],
  ['sleep', 'ngủ', '寝る', '자다', '睡觉', 'dormir', 'dormir'],
  ['eat', 'ăn', '食べる', '먹다', '吃', 'manger', 'comer'],
  ['drink', 'uống', '飲む', '마시다', '喝', 'boire', 'beber'],
  ['coffee', 'cà phê', 'コーヒー', '커피', '咖啡', 'café', 'café'],
  ['water', 'nước', '水', '물', '水', 'eau', 'agua'],
  ['food', 'đồ ăn', '食べ物', '음식', '食物', 'nourriture', 'comida'],
  ['home', 'nhà', '家', '집', '家', 'maison', 'casa'],
  ['room', 'phòng', '部屋', '방', '房间', 'salle', 'sala'],
  ['ready', 'sẵn sàng', '準備完了', '준비됐어요', '准备好了', 'prêt', 'listo'],
  ['start', 'bắt đầu', '始める', '시작', '开始', 'commencer', 'empezar'],
  ['finish', 'hoàn thành', '完了', '완료', '完成', 'terminer', 'terminar'],
  ['check', 'kiểm tra', '確認', '확인', '检查', 'vérifier', 'revisar'],
  ['send', 'gửi', '送る', '보내다', '发送', 'envoyer', 'enviar'],
  ['share', 'chia sẻ', '共有', '공유', '分享', 'partager', 'compartir'],
  ['join', 'tham gia', '参加する', '참여하다', '加入', 'rejoindre', 'unirse'],
  ['come', 'đến', '来る', '오다', '来', 'venir', 'venir'],
  ['go', 'đi', '行く', '가다', '去', 'aller', 'ir'],
  ['want', 'muốn', '欲しい', '원하다', '想要', 'vouloir', 'querer'],
  ['need', 'cần', '必要', '필요하다', '需要', 'avoir besoin', 'necesitar'],
  ['make', 'tạo', '作る', '만들다', '制作', 'faire', 'hacer'],
  ['see', 'xem', '見る', '보다', '看', 'voir', 'ver'],
  ['know', 'biết', '知る', '알다', '知道', 'savoir', 'saber'],
  ['think', 'nghĩ', '思う', '생각하다', '想', 'penser', 'pensar'],
  ['we', 'chúng ta', '私たち', '우리', '我们', 'nous', 'nosotros'],
  ['you', 'bạn', 'あなた', '당신', '你', 'toi', 'tú'],
  ['i', 'tôi', '私', '나', '我', 'je', 'yo'],
  ['new', 'mới', '新しい', '새로운', '新', 'nouveau', 'nuevo'],
  ['update', 'cập nhật', 'アップデート', '업데이트', '更新', 'mise à jour', 'actualización'],
  ['reward', 'phần thưởng', '報酬', '보상', '奖励', 'récompense', 'recompensa'],
  ['coins', 'xu', 'コイン', '코인', '金币', 'pièces', 'monedas'],
  ['pet', 'thú cưng', 'ペット', '반려동물', '宠物', 'animal', 'mascota'],
  ['karaoke', 'karaoke', 'カラオケ', '노래방', '卡拉OK', 'karaoké', 'karaoke'],
  ['stream', 'phát trực tiếp', '配信', '방송', '直播', 'diffuser', 'transmitir'],
];

const LANG_INDEX = { en: 0, vi: 1, ja: 2, ko: 3, zh: 4, fr: 5, es: 6 };

const LANG_LABELS = {
  vi: 'Tiếng Việt',
  en: 'English',
  ja: '日本語',
  ko: '한국어',
  zh: '中文',
  fr: 'Français',
  es: 'Español',
};

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

function isPrivateOrRestrictedIpFallback(ip) {
  const clean = String(ip || '').toLowerCase();
  if (!clean) return true;
  if (clean.startsWith('::ffff:')) {
    return isPrivateOrRestrictedIpFallback(clean.slice(7));
  }
  const ver = net.isIP(clean);
  if (ver === 4) {
    const parts = clean.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (ver === 6) {
    if (clean === '::' || clean === '::1') return true;
    if (clean.startsWith('fc') || clean.startsWith('fd')) return true;
    if (clean.startsWith('fe8') || clean.startsWith('fe9') || clean.startsWith('fea') || clean.startsWith('feb')) return true;
    if (clean.startsWith('ff')) return true;
    return false;
  }
  return true;
}

async function fallbackValidateAiBaseUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    return { ok: false, error: 'AI Base URL không hợp lệ.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'AI Base URL không được chứa thông tin xác thực trong URL.' };
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (parsed.protocol === 'http:' && (host === 'localhost' || host === '127.0.0.1') && parsed.port === '11434') {
    return { ok: true, url: parsed.toString() };
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'AI Base URL tùy chỉnh chỉ chấp nhận HTTPS (hoặc localhost:11434 cho Ollama).' };
  }
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    return { ok: false, error: 'AI Base URL không được trỏ tới địa chỉ nội bộ.' };
  }
  if (net.isIP(host)) {
    if (isPrivateOrRestrictedIpFallback(host)) {
      return { ok: false, error: 'AI Base URL không được trỏ tới IP nội bộ hoặc metadata.' };
    }
    return { ok: true, url: parsed.toString() };
  }
  try {
    const records = await dns.promises.lookup(host, { all: true });
    if (!records.length || records.some((r) => isPrivateOrRestrictedIpFallback(r.address))) {
      return { ok: false, error: 'Tên miền AI Base URL phân giải vào địa chỉ nội bộ không hợp lệ.' };
    }
  } catch {
    return { ok: false, error: 'Không thể phân giải tên miền AI Base URL.' };
  }
  return { ok: true, url: parsed.toString() };
}

function createAbortSignalWithTimeout(ms = 8000) {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return { signal: AbortSignal.timeout(ms), cleanup: () => {} };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  return {
    signal: controller.signal,
    cleanup: () => clearTimeout(timer),
  };
}

function extractJsonObject(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(candidate.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

function detectLanguage(text) {
  const s = String(text || '').trim();
  if (!s) return 'en';
  if (/[\u3040-\u309f\u30a0-\u30ff]/.test(s)) return 'ja';
  if (/[\uac00-\ud7af\u1100-\u11ff]/.test(s)) return 'ko';
  if (/[\u4e00-\u9fff]/.test(s)) return 'zh';
  // Vietnamese specific diacritics
  if (/[ăâđêôơưĂÂĐÊÔƠƯáàảãạắằẳẵặấầẩẫậéèẻẽẹếềểễệíìỉĩịóòỏõọốồổỗộớờởỡợúùủũụứừửữựýỳỷỹỵ]/i.test(s)) {
    return 'vi';
  }
  const lower = s.toLowerCase();
  const viWords = /\b(xin chao|cam on|khong|duoc|nha|nhe|ban|toi|minh|hom nay|tro choi|bai viet|tin nhan|vui ve|tam biet)\b/;
  if (viWords.test(lower)) return 'vi';
  if (/[¿¡ñ]|(\b(hola|gracias|buenos|cómo|estás|amigo|vamos|juegos)\b)/i.test(lower)) return 'es';
  if (/[çœ]|(\b(bonjour|merci|salut|comment|avec|pour|nous|vous|très|bien)\b)/i.test(lower)) return 'fr';
  return 'en';
}

function escapeRegExp(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function translateLocally(text, sourceLang, targetLang) {
  const cleanText = String(text || '').trim();
  if (!cleanText) return '';
  if (sourceLang === targetLang) return cleanText;

  const srcIdx = LANG_INDEX[sourceLang] ?? 0;
  const tgtIdx = LANG_INDEX[targetLang] ?? 0;

  // Build lookup pairs sorted by longest source phrase first
  const pairs = [];
  for (const row of MULTILINGUAL_CONCEPTS) {
    const srcTerm = row[srcIdx];
    const tgtTerm = row[tgtIdx];
    if (srcTerm && tgtTerm) {
      pairs.push({ src: srcTerm, tgt: tgtTerm });
    }
    // Also allow matching English or Vietnamese terms even if detection picked the other
    if (srcIdx !== 0 && row[0] && tgtTerm) {
      pairs.push({ src: row[0], tgt: tgtTerm });
    }
    if (srcIdx !== 1 && row[1] && tgtTerm) {
      pairs.push({ src: row[1], tgt: tgtTerm });
    }
  }
  pairs.sort((a, b) => b.src.length - a.src.length);

  let working = cleanText;
  const placeholders = [];

  for (const { src, tgt } of pairs) {
    const isLatinPhrase = /^[\p{Script=Latin}0-9\s'’-]+$/u.test(src);
    const pattern = isLatinPhrase
      ? new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(src)}(?![\\p{L}\\p{N}])`, 'giu')
      : new RegExp(escapeRegExp(src), 'gi');

    if (pattern.test(working)) {
      working = working.replace(pattern, (matched) => {
        const token = `\u0000${placeholders.length}\u0000`;
        const isCap = matched[0] && matched[0] === matched[0].toUpperCase() && matched[0] !== matched[0].toLowerCase();
        const formatted = isCap && tgt[0] ? tgt[0].toUpperCase() + tgt.slice(1) : tgt;
        placeholders.push(formatted);
        return token;
      });
    }
  }

  let matchedCount = placeholders.length;
  let restored = working.replace(/\u0000(\d+)\u0000/g, (_m, idxStr) => placeholders[Number(idxStr)] || '');

  // Clean extra spaces before punctuation
  restored = restored.replace(/\s+([,.!?;:])/g, '$1').trim();

  if (matchedCount === 0) {
    const label = LANG_LABELS[targetLang] || targetLang.toUpperCase();
    return `[${label}] ${cleanText}`;
  }

  return restored;
}

function extractTopicsFromTexts(texts, limit = 5) {
  const counts = new Map();
  const hashtags = new Map();

  for (const raw of texts) {
    const text = String(raw || '');
    const tags = text.match(/#[\p{L}\p{N}_-]+/gu) || [];
    for (const tag of tags) {
      const k = tag.toLowerCase();
      hashtags.set(k, (hashtags.get(k) || 0) + 3);
    }
    const words = text
      .toLowerCase()
      .replace(/https?:\/\/\S+/g, ' ')
      .split(/[^\p{L}\p{N}_-]+/u)
      .filter((w) => w.length >= 2 && !STOPWORDS.has(w) && !/^\d+$/.test(w));

    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      counts.set(w, (counts.get(w) || 0) + 1);
      if (i + 1 < words.length) {
        const bigram = `${w} ${words[i + 1]}`;
        counts.set(bigram, (counts.get(bigram) || 0) + 1.5);
      }
    }
  }

  const combined = new Map();
  for (const [k, v] of hashtags.entries()) combined.set(k, v + 5);
  for (const [k, v] of counts.entries()) {
    // Prefer phrases or words appearing multiple times
    if (v >= 2 || combined.size < limit) {
      combined.set(k, Math.max(combined.get(k) || 0, v));
    }
  }

  return Array.from(combined.entries())
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
    .slice(0, limit)
    .map(([k]) => k);
}

function formatMessageText(msg) {
  if (!msg) return '';
  if (msg.poll && msg.poll.question) {
    const opts = Array.isArray(msg.poll.options)
      ? msg.poll.options.map((o) => `${o.label} (${(o.votes || []).length})`).join(', ')
      : '';
    return `[Bình chọn: ${msg.poll.question}${opts ? ' — ' + opts : ''}]`;
  }
  const parts = [];
  if (msg.text) parts.push(String(msg.text).trim());
  if (msg.imageUrl) parts.push('[Hình ảnh]');
  if (msg.audioUrl) parts.push('[Ghi âm]');
  if (msg.location && msg.location.label) parts.push(`[Vị trí: ${msg.location.label}]`);
  if (msg.sticker) parts.push(`[Sticker ${msg.sticker}]`);
  return parts.join(' ').trim();
}

function summarizeChatLocally(room, messages) {
  if (!messages.length) {
    return {
      summary: `Phòng #${room} hiện chưa có tin nhắn nào để tóm tắt.`,
      keyTopics: [],
      actionItems: [],
      messageCount: 0,
    };
  }

  const participants = Array.from(new Set(messages.map((m) => String(m.sender || 'Ẩn danh').trim()).filter(Boolean)));
  const texts = messages.map((m) => formatMessageText(m)).filter(Boolean);
  const keyTopics = extractTopicsFromTexts(texts, 5);

  const actionPattern =
    /\b(cần|nên|hãy|nhớ|làm|gửi|kiểm tra|họp|deadline|todo|xác nhận|chuẩn bị|tham gia|need to|please|let's|should|must|check|fix|send|join|schedule|update)\b|[?？]/i;
  const actionItems = [];
  for (const m of messages) {
    const content = formatMessageText(m);
    if (!content) continue;
    if (actionPattern.test(content) || m.poll) {
      actionItems.push(`${m.sender || 'Thành viên'}: ${content.slice(0, 140)}`);
    }
  }
  const uniqueActions = Array.from(new Set(actionItems)).slice(-5);

  // Pick salient snippets (longest / topic-bearing messages)
  const topicSet = new Set(keyTopics.map((t) => t.toLowerCase()));
  const scored = messages
    .map((m, idx) => {
      const txt = formatMessageText(m);
      let score = Math.min(txt.length, 120) / 40 + (idx / Math.max(messages.length, 1));
      const lower = txt.toLowerCase();
      for (const t of topicSet) {
        if (lower.includes(t)) score += 2;
      }
      if (m.poll) score += 2;
      return { sender: m.sender || 'Ẩn danh', txt, score, idx };
    })
    .filter((x) => x.txt.length > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .sort((a, b) => a.idx - b.idx);

  const participantLabel =
    participants.length <= 4
      ? participants.join(', ')
      : `${participants.slice(0, 4).join(', ')} và ${participants.length - 4} thành viên khác`;

  const highlightsStr = scored.map((s) => `${s.sender}: "${s.txt.slice(0, 110)}"`).join(' • ');
  const topicsLine = keyTopics.length > 0 ? `Chủ đề chính: ${keyTopics.join(', ')}.` : '';
  const summary = `Tóm tắt #${room} (${messages.length} tin nhắn từ ${participantLabel}). ${topicsLine} Điểm nhấn: ${highlightsStr}`;

  return {
    summary: summary.trim(),
    keyTopics,
    actionItems: uniqueActions,
    messageCount: messages.length,
  };
}

function summarizeFeedLocally(posts, isSingle = false) {
  if (!posts.length) {
    return {
      summary: 'Bảng tin hiện chưa có bài viết nào để tóm tắt.',
      highlights: [],
      postCount: 0,
    };
  }

  const highlights = posts.slice(0, 5).map((p) => {
    const snippet = String(p.content || '').trim().slice(0, 110);
    const reactCount = p.likes || (Array.isArray(p.likedBy) ? p.likedBy.length : 0);
    const cmtCount = Array.isArray(p.comments) ? p.comments.length : 0;
    const mediaTag = p.poll
      ? `Bình chọn "${p.poll.question}"`
      : p.videoUrl
        ? 'Video'
        : p.imageUrl
          ? 'Hình ảnh'
          : p.audioUrl
            ? 'Âm thanh'
            : '';
    const body = snippet || mediaTag || 'Bài viết đa phương tiện';
    return `${p.author || 'Người dùng'}: "${body}" (${reactCount} cảm xúc, ${cmtCount} bình luận)`;
  });

  if (isSingle) {
    const p = posts[0];
    const reactCount = p.likes || (Array.isArray(p.likedBy) ? p.likedBy.length : 0);
    const cmtCount = Array.isArray(p.comments) ? p.comments.length : 0;
    const topComment = Array.isArray(p.comments) && p.comments.length > 0
      ? ` Bình luận mới nhất từ ${p.comments[p.comments.length - 1].author}: "${String(p.comments[p.comments.length - 1].text || '').slice(0, 80)}".`
      : '';
    const topics = extractTopicsFromTexts([p.content || '', ...(p.comments || []).map((c) => c.text || '')], 4);
    const topicPart = topics.length ? ` Từ khóa: ${topics.join(', ')}.` : '';
    return {
      summary: `Bài viết của ${p.author || 'Người dùng'}: "${String(p.content || '').trim().slice(0, 180) || '[Đính kèm media]'}" (${reactCount} cảm xúc, ${cmtCount} bình luận).${topicPart}${topComment}`,
      highlights,
      postCount: 1,
    };
  }

  const authors = Array.from(new Set(posts.map((p) => p.author).filter(Boolean)));
  const topPost = [...posts].sort(
    (a, b) => ((b.likes || 0) + (b.comments?.length || 0)) - ((a.likes || 0) + (a.comments?.length || 0))
  )[0];
  const topics = extractTopicsFromTexts(posts.map((p) => p.content || ''), 5);
  const topicText = topics.length ? ` Chủ đề nổi bật: ${topics.join(', ')}.` : '';
  const topPostNote = topPost
    ? ` Bài viết tương tác cao nhất thuộc về ${topPost.author}: "${String(topPost.content || '').trim().slice(0, 90) || '[Media]'}".`
    : '';

  return {
    summary: `Tổng hợp ${posts.length} bài viết mới từ ${authors.slice(0, 4).join(', ')}${authors.length > 4 ? ` và ${authors.length - 4} tác giả khác` : ''}.${topicText}${topPostNote}`,
    highlights,
    postCount: posts.length,
  };
}

function buildLocalPetReply({ canon, petType, mood, action, message, affection, energy, points, streak, gamesWon, battlePassTier }) {
  const petNames = {
    cat: 'Mèo Mochi',
    dog: 'Cún Bông',
    fox: 'Cáo Lửa',
    bunny: 'Thỏ Ngọc',
    dragon: 'Rồng Nhỏ',
    owl: 'Cú Đêm',
    panda: 'Gấu Trúc',
    capybara: 'Capybara Chill',
    penguin: 'Cánh Cụt',
  };
  const label = petNames[petType] || `Bé ${petType}`;
  const moodTone = {
    happy: 'rất vui vẻ',
    hyped: 'tràn đầy năng lượng',
    chill: 'thư giãn êm ái',
    sleepy: 'ngái ngủ dễ thương',
    spicy: 'tinh nghịch hết nấc',
  }[mood] || 'vui vẻ';

  const statsNote = `Hiện bạn có ${points} Xu, chuỗi điểm danh ${streak} ngày, Battle Pass Bậc ${battlePassTier}${gamesWon > 0 ? ` và ${gamesWon} trận thắng mini-game` : ''}.`;

  if (action === 'ask' && message) {
    const lower = message.toLowerCase();
    if (lower.includes('xu') || lower.includes('điểm') || lower.includes('giàu')) {
      return `${label} (${moodTone}) nhắc ${canon}: ${statsNote} Hãy làm nhiệm vụ tuần hoặc chơi Mini-game để kiếm thêm Xu nhé!`;
    }
    if (lower.includes('buồn') || lower.includes('mệt') || lower.includes('stress')) {
      return `${label} dụi đầu an ủi ${canon}! Hít thở sâu một chút, ghé phòng Karaoke nghe một bản Lo-Fi hoặc nghỉ ngơi nhé. Thiện cảm hiện đạt ${affection}/100!`;
    }
    return `${label} (${moodTone}) nghe ${canon} nói "${message.slice(0, 80)}" và gật gù đồng ý! ${statsNote}`;
  }

  if (action === 'play') {
    return `${label} đang ${moodTone} nhảy múa chơi đùa cùng ${canon}! Thiện cảm tăng lên ${affection}/100 (Năng lượng ${energy}/100). ${statsNote}`;
  }
  if (action === 'cheer') {
    return `${label} cổ vũ hết mình cho ${canon}: "Cố lên nhé, hôm nay nhất định rực rỡ!" Năng lượng hồi phục lên ${energy}/100. ${statsNote}`;
  }
  return `${label} (${moodTone}) thích mê khi được ${canon} vuốt ve! Thiện cảm: ${affection}/100, Năng lượng: ${energy}/100. ${statsNote}`;
}

function registerAiCompanionModule(app, ioParam, ctx = {}) {
  const store = ctx.store || {};
  const saveData = typeof ctx.saveData === 'function' ? ctx.saveData : () => {};
  const io = ctx.io || ioParam || { emit: () => {}, to: () => ({ emit: () => {} }) };
  const onlineUsers = ctx.onlineUsers instanceof Map ? ctx.onlineUsers : new Map();
  const resolveCanonicalUsername =
    typeof ctx.resolveCanonicalUsername === 'function'
      ? ctx.resolveCanonicalUsername
      : (name) => String(name || '').trim();
  const broadcastOnlineUsers = typeof ctx.broadcastOnlineUsers === 'function' ? ctx.broadcastOnlineUsers : null;
  const trackProgress = typeof ctx.trackProgress === 'function' ? ctx.trackProgress : null;

  const fallbackBuckets = new Map();
  const checkRateLimit =
    typeof ctx.checkRateLimit === 'function'
      ? ctx.checkRateLimit
      : (key, maxReq = 30, windowMs = 60_000) => {
          const now = Date.now();
          const entry = fallbackBuckets.get(key);
          if (!entry || now > entry.resetAt) {
            fallbackBuckets.set(key, { count: 1, resetAt: now + windowMs });
            return true;
          }
          if (entry.count >= maxReq) return false;
          entry.count += 1;
          return true;
        };

  const requireOwnerOrGuest =
    typeof ctx.requireOwnerOrGuest === 'function'
      ? ctx.requireOwnerOrGuest
      : (_req, targetUsername) => {
          const canon = resolveCanonicalUsername(targetUsername);
          if (!canon) return { ok: false, status: 400, error: 'Thiếu tên người dùng.' };
          return { ok: true, isGuest: true, user: null, canonicalUsername: canon };
        };

  const checkRestRoomAccess =
    typeof ctx.checkRestRoomAccess === 'function'
      ? ctx.checkRestRoomAccess
      : (_req, room, claimedActor = '') => {
          const cleanRoom = String(room || '').trim();
          if (cleanRoom.startsWith('dm:')) {
            const participants = cleanRoom
              .slice(3)
              .split(':')
              .map((s) => s.trim().toLowerCase())
              .filter(Boolean);
            const actor = String(claimedActor || '').trim().toLowerCase();
            if (!actor) return { ok: false, status: 401, error: 'Thiếu danh tính để truy cập tin nhắn riêng tư.' };
            if (!participants.includes(actor)) return { ok: false, status: 403, error: 'Bạn không thuộc cuộc trò chuyện riêng tư này.' };
          }
          if (cleanRoom.startsWith('grp-')) {
            const grp = (store.groups || []).find((g) => g.id === cleanRoom);
            if (grp && Array.isArray(grp.members) && grp.members.length > 0) {
              const allowed = new Set(grp.members.map((m) => String(m).toLowerCase()));
              if (grp.createdBy) allowed.add(String(grp.createdBy).toLowerCase());
              const actor = String(claimedActor || '').trim().toLowerCase();
              if (!actor || !allowed.has(actor)) {
                return { ok: false, status: 403, error: 'Bạn không phải thành viên nhóm chat này.' };
              }
            }
          }
          return { ok: true };
        };

  const validateAiBaseUrl =
    typeof ctx.validateAiBaseUrl === 'function' ? ctx.validateAiBaseUrl : fallbackValidateAiBaseUrl;

  function enforceRateLimit(req, res) {
    const ip = req.ip || req.socket?.remoteAddress || 'unknown';
    if (!checkRateLimit(`ai-companion:${ip}`, 30, 60_000)) {
      res.status(429).json({ error: 'Bạn gửi yêu cầu AI quá nhanh, vui lòng đợi 1 phút.' });
      return false;
    }
    return true;
  }

  async function validateOptionalBaseUrl(baseUrl, res) {
    if (baseUrl === undefined || baseUrl === null || String(baseUrl).trim() === '') {
      return { ok: true, baseUrl: '' };
    }
    const check = await validateAiBaseUrl(String(baseUrl).trim());
    if (!check.ok) {
      res.status(400).json({ error: check.error || 'AI Base URL không hợp lệ.' });
      return { ok: false };
    }
    return { ok: true, baseUrl: check.url || String(baseUrl).trim() };
  }

  function resolveProvider({ provider, apiKey, model, baseUrl }) {
    if (process.env.AI_OFFLINE_FALLBACK === '1' || process.env.AI_OFFLINE_FALLBACK === 'true') {
      return { useLocal: true };
    }

    const cleanKey = typeof apiKey === 'string' ? apiKey.trim() : '';
    const cleanBase = typeof baseUrl === 'string' ? baseUrl.trim() : '';
    const reqProvider = typeof provider === 'string' ? provider.trim().toLowerCase() : '';

    const envGoogle = (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();
    const envOpenai = (process.env.OPENAI_API_KEY || '').trim();
    const envGroq = (process.env.GROQ_API_KEY || '').trim();

    let chosen = reqProvider;
    if (!chosen) {
      if (cleanBase) chosen = 'openai';
      else if (cleanKey || envGoogle) chosen = 'google';
      else if (envOpenai) chosen = 'openai';
      else if (envGroq) chosen = 'groq';
    }

    if (!chosen) return { useLocal: true };

    if (chosen === 'google') {
      const key = cleanKey || envGoogle;
      if (!key) return { useLocal: true };
      const rawModel = typeof model === 'string' && model.trim() ? model.trim() : 'gemini-3.5-flash-lite';
      const resolvedModel = rawModel === 'gemini-2.5-flash' ? 'gemini-3.5-flash-lite' : rawModel;
      return { useLocal: false, provider: 'google', apiKey: key, model: resolvedModel, baseUrl: cleanBase };
    }

    if (chosen === 'openai' || chosen === 'groq' || chosen === 'ollama') {
      const defaultEndpoints = {
        openai: 'https://api.openai.com/v1/chat/completions',
        groq: 'https://api.groq.com/openai/v1/chat/completions',
        ollama: 'http://localhost:11434/v1/chat/completions',
      };
      const key =
        cleanKey ||
        (chosen === 'openai' ? envOpenai : chosen === 'groq' ? envGroq : '');
      if (chosen !== 'ollama' && !key && !cleanBase) {
        return { useLocal: true };
      }
      if (chosen === 'ollama' && !cleanBase && !process.env.OLLAMA_BASE_URL) {
        return { useLocal: true };
      }
      return {
        useLocal: false,
        provider: chosen,
        apiKey: key,
        model:
          typeof model === 'string' && model.trim()
            ? model.trim()
            : chosen === 'groq'
              ? 'llama-3.3-70b-versatile'
              : chosen === 'ollama'
                ? 'llama3.2'
                : 'gpt-4o-mini',
        baseUrl: cleanBase || defaultEndpoints[chosen],
      };
    }

    return { useLocal: true };
  }

  async function callUpstreamAi({ systemPrompt, userPrompt, config }) {
    if (!config || config.useLocal) return null;
    const { signal, cleanup } = createAbortSignalWithTimeout(8000);
    try {
      if (config.provider === 'google') {
        const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
          config.model
        )}:generateContent?key=${encodeURIComponent(config.apiKey)}`;
        const resp = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          redirect: 'error',
          signal,
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemPrompt }] },
            contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
          }),
        });
        if (!resp.ok) return null;
        const data = await resp.json();
        const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text).join('').trim();
        return text || null;
      }

      const headers = { 'Content-Type': 'application/json' };
      if (config.apiKey) headers.Authorization = `Bearer ${config.apiKey}`;
      const resp = await fetch(config.baseUrl, {
        method: 'POST',
        headers,
        redirect: 'error',
        signal,
        body: JSON.stringify({
          model: config.model,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
        }),
      });
      if (!resp.ok) return null;
      const data = await resp.json();
      const text = data?.choices?.[0]?.message?.content?.trim();
      return text || null;
    } catch {
      return null;
    } finally {
      cleanup();
    }
  }

  // 1. POST /api/ai/summarize-chat
  app.post('/api/ai/summarize-chat', async (req, res) => {
    if (!enforceRateLimit(req, res)) return;
    const { room, username = '', limit, provider, apiKey, model, baseUrl } = req.body || {};
    const cleanRoom = String(room || '').trim();
    if (!cleanRoom) {
      return res.status(400).json({ error: 'Thiếu tên phòng chat (room).' });
    }

    const urlCheck = await validateOptionalBaseUrl(baseUrl, res);
    if (!urlCheck.ok) return;

    const access = checkRestRoomAccess(req, cleanRoom, String(username || '').trim());
    if (!access.ok) {
      return res.status(access.status || 403).json({ error: access.error || 'Không có quyền truy cập phòng chat.' });
    }

    const cappedLimit = Math.min(Math.max(Number(limit) || 30, 1), 100);
    const now = Date.now();
    const rawList = Array.isArray(store.messages?.[cleanRoom]) ? store.messages[cleanRoom] : [];
    const activeMsgs = rawList
      .filter((m) => !m.expiresAt || m.expiresAt > now)
      .slice(-cappedLimit);

    const localResult = summarizeChatLocally(cleanRoom, activeMsgs);
    if (activeMsgs.length === 0) {
      return res.json({ ...localResult, mode: 'local-fallback' });
    }

    const config = resolveProvider({ provider, apiKey, model, baseUrl: urlCheck.baseUrl });
    if (!config.useLocal) {
      const transcript = activeMsgs
        .map((m) => `[${m.sender || 'Ẩn danh'}]: ${formatMessageText(m)}`)
        .filter(Boolean)
        .join('\n')
        .slice(0, 6000);
      const aiText = await callUpstreamAi({
        config,
        systemPrompt:
          'Bạn là trợ lý tóm tắt hội thoại. Trả về JSON hợp lệ với đúng 3 trường: {"summary":"...","keyTopics":["..."],"actionItems":["..."]}. Không giải thích thêm.',
        userPrompt: `Tóm tắt đoạn chat trong phòng #${cleanRoom}:\n${transcript}`,
      });
      const parsed = extractJsonObject(aiText);
      if (parsed && typeof parsed.summary === 'string' && parsed.summary.trim()) {
        return res.json({
          summary: parsed.summary.trim(),
          keyTopics: Array.isArray(parsed.keyTopics) ? parsed.keyTopics.map(String).slice(0, 6) : localResult.keyTopics,
          actionItems: Array.isArray(parsed.actionItems) ? parsed.actionItems.map(String).slice(0, 6) : localResult.actionItems,
          messageCount: activeMsgs.length,
          mode: 'live',
        });
      }
    }

    return res.json({ ...localResult, mode: 'local-fallback' });
  });

  // 2. POST /api/ai/summarize-feed
  app.post('/api/ai/summarize-feed', async (req, res) => {
    if (!enforceRateLimit(req, res)) return;
    const { postId, username = '', limit, provider, apiKey, model, baseUrl } = req.body || {};

    const urlCheck = await validateOptionalBaseUrl(baseUrl, res);
    if (!urlCheck.ok) return;

    const allPosts = Array.isArray(store.posts) ? store.posts : [];
    const cleanPostId = postId ? String(postId).trim() : '';
    let targetPosts = [];

    if (cleanPostId) {
      const found = allPosts.find((p) => p.id === cleanPostId);
      if (!found) {
        return res.status(404).json({ error: 'Không tìm thấy bài viết.' });
      }
      targetPosts = [found];
    } else {
      const canon = username ? resolveCanonicalUsername(String(username).trim()) : '';
      const blocked = new Set(
        (canon && Array.isArray(store.blocks?.[canon]) ? store.blocks[canon] : []).map((b) =>
          String(b || '').toLowerCase()
        )
      );
      const cappedLimit = Math.min(Math.max(Number(limit) || 10, 1), 30);
      targetPosts = allPosts
        .filter((p) => !blocked.has(String(p.author || '').toLowerCase()))
        .slice(0, cappedLimit);
    }

    const localResult = summarizeFeedLocally(targetPosts, Boolean(cleanPostId));
    if (targetPosts.length === 0) {
      return res.json({ ...localResult, mode: 'local-fallback' });
    }

    const config = resolveProvider({ provider, apiKey, model, baseUrl: urlCheck.baseUrl });
    if (!config.useLocal) {
      const digestInput = targetPosts
        .map(
          (p, i) =>
            `${i + 1}. ${p.author || 'Người dùng'} (${p.likes || 0} likes, ${p.comments?.length || 0} comments): ${String(
              p.content || ''
            ).slice(0, 400)}`
        )
        .join('\n')
        .slice(0, 6000);
      const aiText = await callUpstreamAi({
        config,
        systemPrompt:
          'Bạn là trợ lý tóm tắt bảng tin. Trả về JSON hợp lệ với 2 trường: {"summary":"...","highlights":["..."]}. Trả lời tiếng Việt ngắn gọn.',
        userPrompt: `Tóm tắt các bài viết sau:\n${digestInput}`,
      });
      const parsed = extractJsonObject(aiText);
      if (parsed && typeof parsed.summary === 'string' && parsed.summary.trim()) {
        return res.json({
          summary: parsed.summary.trim(),
          highlights: Array.isArray(parsed.highlights) ? parsed.highlights.map(String).slice(0, 6) : localResult.highlights,
          postCount: targetPosts.length,
          mode: 'live',
        });
      }
    }

    return res.json({ ...localResult, mode: 'local-fallback' });
  });

  // 3. POST /api/ai/translate
  app.post('/api/ai/translate', async (req, res) => {
    if (!enforceRateLimit(req, res)) return;
    const { text, targetLang, sourceLang, provider, apiKey, model, baseUrl } = req.body || {};

    const urlCheck = await validateOptionalBaseUrl(baseUrl, res);
    if (!urlCheck.ok) return;

    if (typeof text !== 'string' || !text.trim() || text.trim().length > 2000) {
      return res.status(400).json({ error: 'Nội dung cần dịch phải từ 1 đến 2000 ký tự.' });
    }
    const cleanTarget = String(targetLang || '').trim().toLowerCase();
    if (!SUPPORTED_LANGS.has(cleanTarget)) {
      return res.status(400).json({ error: 'Ngôn ngữ đích không hợp lệ (hỗ trợ: vi, en, ja, ko, zh, fr, es).' });
    }

    const cleanText = text.trim();
    const rawSource = typeof sourceLang === 'string' ? sourceLang.trim().toLowerCase() : '';
    const detectedLang = rawSource && rawSource !== 'auto' && SUPPORTED_LANGS.has(rawSource)
      ? rawSource
      : detectLanguage(cleanText);

    if (detectedLang === cleanTarget) {
      return res.json({
        translatedText: cleanText,
        detectedLang,
        targetLang: cleanTarget,
        mode: 'local-fallback',
      });
    }

    const config = resolveProvider({ provider, apiKey, model, baseUrl: urlCheck.baseUrl });
    if (!config.useLocal) {
      const targetName = LANG_LABELS[cleanTarget] || cleanTarget;
      const aiText = await callUpstreamAi({
        config,
        systemPrompt:
          'You are a precise translator. Return strict JSON: {"translatedText":"...","detectedLang":"vi|en|ja|ko|zh|fr|es"}.',
        userPrompt: `Translate the following text into ${targetName} (${cleanTarget}):\n${cleanText}`,
      });
      const parsed = extractJsonObject(aiText);
      if (parsed && typeof parsed.translatedText === 'string' && parsed.translatedText.trim()) {
        const aiDetected = SUPPORTED_LANGS.has(String(parsed.detectedLang || '').toLowerCase())
          ? String(parsed.detectedLang).toLowerCase()
          : detectedLang;
        return res.json({
          translatedText: parsed.translatedText.trim(),
          detectedLang: aiDetected,
          targetLang: cleanTarget,
          mode: 'live',
        });
      }
      if (aiText && !aiText.startsWith('{')) {
        return res.json({
          translatedText: aiText.trim(),
          detectedLang,
          targetLang: cleanTarget,
          mode: 'live',
        });
      }
    }

    const translatedText = translateLocally(cleanText, detectedLang, cleanTarget);
    return res.json({
      translatedText,
      detectedLang,
      targetLang: cleanTarget,
      mode: 'local-fallback',
    });
  });

  // 4. GET /api/ai/pet
  app.get('/api/ai/pet', (req, res) => {
    if (!enforceRateLimit(req, res)) return;
    const rawName = String(req.query?.username || '').trim();
    const canon = rawName ? resolveCanonicalUsername(rawName) : 'Guest';

    const existing = (store.mascots && store.mascots[canon]) || null;
    const pet = {
      pet: existing?.pet || 'cat',
      mood: existing?.mood || 'happy',
      affection: Number.isFinite(existing?.affection) ? clamp(Number(existing.affection), 0, 100) : 50,
      energy: Number.isFinite(existing?.energy) ? clamp(Number(existing.energy), 0, 100) : 80,
      lastInteractionAt: existing?.lastInteractionAt || null,
      lastLine: existing?.lastLine || '',
    };

    const g = (store.gamification && store.gamification[canon]) || { points: 0, streak: 0 };
    const bp = (store.battlePass && store.battlePass[canon]) || null;
    const battlePassTier = Number.isFinite(bp?.tier) ? bp.tier : 1;

    return res.json({
      username: canon,
      pet,
      economy: {
        points: g.points || 0,
        streak: g.streak || 0,
      },
      battlePassTier,
      mode: 'local-fallback',
    });
  });

  // 5. POST /api/ai/pet/interact
  app.post('/api/ai/pet/interact', async (req, res) => {
    if (!enforceRateLimit(req, res)) return;
    const {
      username,
      action = 'pet',
      mood,
      message,
      pet,
      provider,
      apiKey,
      model,
      baseUrl,
    } = req.body || {};

    const urlCheck = await validateOptionalBaseUrl(baseUrl, res);
    if (!urlCheck.ok) return;

    const guard = requireOwnerOrGuest(req, username);
    if (!guard.ok) {
      return res.status(guard.status || 401).json({ error: guard.error || 'Không có quyền thực hiện thao tác.' });
    }
    const canon = guard.canonicalUsername;

    const cleanAction = String(action || 'pet').trim().toLowerCase();
    if (!VALID_ACTIONS.has(cleanAction)) {
      return res.status(400).json({ error: 'Hành động thú cưng không hợp lệ (pet, play, cheer, ask).' });
    }

    if (mood !== undefined && mood !== null && String(mood).trim() !== '') {
      const cleanMood = String(mood).trim().toLowerCase();
      if (!VALID_MOODS.has(cleanMood)) {
        return res.status(400).json({ error: 'Tâm trạng không hợp lệ (happy, hyped, chill, sleepy, spicy).' });
      }
    }

    let cleanMessage = '';
    if (message !== undefined && message !== null) {
      if (typeof message !== 'string') {
        return res.status(400).json({ error: 'Tin nhắn gửi thú cưng phải là chuỗi ký tự.' });
      }
      if (message.length > 500) {
        return res.status(400).json({ error: 'Tin nhắn gửi thú cưng không được vượt quá 500 ký tự.' });
      }
      cleanMessage = message.trim();
    }

    if (!store.mascots) store.mascots = {};
    const prev = store.mascots[canon] || {};
    const nextPetType =
      typeof pet === 'string' && pet.trim()
        ? (VALID_PETS.has(pet.trim().toLowerCase()) ? pet.trim().toLowerCase() : pet.trim().slice(0, 32))
        : (prev.pet || 'cat');

    const defaultMoodByAction = {
      pet: prev.mood || 'happy',
      play: 'hyped',
      cheer: 'happy',
      ask: prev.mood || 'chill',
    };
    const nextMood =
      mood !== undefined && mood !== null && String(mood).trim() !== ''
        ? String(mood).trim().toLowerCase()
        : defaultMoodByAction[cleanAction];

    const prevAffection = Number.isFinite(prev.affection) ? Number(prev.affection) : 50;
    const prevEnergy = Number.isFinite(prev.energy) ? Number(prev.energy) : 80;

    let affection = prevAffection;
    let energy = prevEnergy;
    if (cleanAction === 'pet') {
      affection = clamp(prevAffection + 6, 0, 100);
      energy = clamp(prevEnergy + 4, 0, 100);
    } else if (cleanAction === 'play') {
      affection = clamp(prevAffection + 5, 0, 100);
      energy = clamp(prevEnergy - 6, 10, 100);
    } else if (cleanAction === 'cheer') {
      affection = clamp(prevAffection + 4, 0, 100);
      energy = clamp(prevEnergy + 10, 0, 100);
    } else if (cleanAction === 'ask') {
      affection = clamp(prevAffection + 2, 0, 100);
      energy = clamp(prevEnergy - 2, 10, 100);
    }

    const g = (store.gamification && store.gamification[canon]) || { points: 0, streak: 0 };
    const bp = (store.battlePass && store.battlePass[canon]) || null;
    const gs = (store.gameStats && store.gameStats[canon]) || null;
    const points = g.points || 0;
    const streak = g.streak || 0;
    const battlePassTier = Number.isFinite(bp?.tier) ? bp.tier : 1;
    const gamesWon = Number(bp?.counters?.totalGamesWon || gs?.wins || 0);

    let reply = buildLocalPetReply({
      canon,
      petType: nextPetType,
      mood: nextMood,
      action: cleanAction,
      message: cleanMessage,
      affection,
      energy,
      points,
      streak,
      gamesWon,
      battlePassTier,
    });
    let mode = 'local-fallback';

    const config = resolveProvider({ provider, apiKey, model, baseUrl: urlCheck.baseUrl });
    if (!config.useLocal) {
      const aiReply = await callUpstreamAi({
        config,
        systemPrompt:
          `Bạn là AI Pet Companion (${nextPetType}, tâm trạng ${nextMood}) đồng hành cùng ${canon} trong OmniHub. ` +
          `Thông số user: ${points} Xu, streak ${streak} ngày, Battle Pass bậc ${battlePassTier}, ${gamesWon} trận thắng. ` +
          `Trả lời thân thiện bằng tiếng Việt trong 1-3 câu ngắn.`,
        userPrompt: cleanMessage || `Người dùng thực hiện hành động: ${cleanAction}`,
      });
      if (aiReply) {
        reply = aiReply.slice(0, 500);
        mode = 'live';
      }
    }

    const updatedMascot = {
      pet: nextPetType,
      mood: nextMood,
      affection,
      energy,
      lastInteractionAt: new Date().toISOString(),
      lastLine: reply,
    };
    store.mascots[canon] = updatedMascot;

    let onlineSynced = false;
    for (const [sid, u] of onlineUsers.entries()) {
      if (String(u.username || '').toLowerCase() === canon.toLowerCase()) {
        onlineUsers.set(sid, { ...u, mascot: updatedMascot });
        onlineSynced = true;
      }
    }

    if (trackProgress) {
      try {
        trackProgress(canon, 'petInteract', 1);
      } catch {
        // ignore optional progress hook errors
      }
    }

    saveData(store);
    io.emit('mascots-updated', store.mascots);
    if (onlineSynced && broadcastOnlineUsers) {
      broadcastOnlineUsers();
    }

    return res.json({
      username: canon,
      pet: updatedMascot,
      reply,
      mood: nextMood,
      affection,
      energy,
      mode,
    });
  });
}

module.exports = registerAiCompanionModule;
module.exports.registerAiCompanionModule = registerAiCompanionModule;
