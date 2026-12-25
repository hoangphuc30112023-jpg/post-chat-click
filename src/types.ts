export type TabId =
  | 'chat'
  | 'feed'
  | 'youtube'
  | 'live'
  | 'voice'
  | 'games'
  | 'ai'
  | 'automation'
  | 'shop'
  | 'account';

export interface AppNotification {
  id: string;
  type: 'like' | 'comment' | 'gift' | 'live' | 'chat' | 'game' | 'call' | 'system';
  title: string;
  message: string;
  tab?: TabId;
  createdAt: string;
  read: boolean;
}

export interface NotificationPrefs {
  chat: boolean;
  feed: boolean;
  live: boolean;
  call: boolean;
  game: boolean;
  sound: boolean;
  desktopPush: boolean;
}

export interface UserCosmetics {
  owned: string[];
  activeFrame: string;
  activeBadge: string;
}

export interface LinkedAccounts {
  google?: {
    email: string;
    name?: string;
    linkedAt?: string;
  };
  youtube?: string;
  discord?: string;
  gameId?: string;
  phone?: string;
}

export interface UserProfile {
  id: string;
  username: string;
  email: string;
  avatar: string;
  bio?: string;
  hasPassword?: boolean;
  isAdmin?: boolean;
  linkedAccounts: LinkedAccounts;
}

export interface LocationTag {
  label: string;
  lat?: number;
  lng?: number;
}

export interface ChatPoll {
  question: string;
  options: { label: string; votes: string[] }[];
  expiresAt?: string;
}

export interface ChatMessage {
  id: string;
  room: string;
  sender: string;
  text: string;
  imageUrl?: string;
  audioUrl?: string;
  fileUrl?: string;
  fileName?: string;
  fileSize?: number;
  sticker?: string;
  poll?: ChatPoll;
  location?: LocationTag;
  replyTo?: { id: string; sender: string; text: string };
  reactions?: Record<string, string>;
  expiresAt?: number;
  scheduled?: boolean;
  editedAt?: string;
  createdAt: string;
}

export interface RoomTopic {
  topic: string;
  updatedBy: string;
  updatedAt: string;
}

export interface RoomPad {
  room: string;
  title: string;
  content: string;
  updatedBy: string;
  updatedAt: string;
  version: number;
}

export interface AppOverview {
  appName: string;
  version: string;
  apkAvailable: boolean;
  apkUrl: string;
  publicRoomsCount: number;
  onlineCount: number;
  postsCount: number;
}

export interface Story {
  id: string;
  author: string;
  avatar: string;
  mediaUrl?: string;
  videoUrl?: string;
  text?: string;
  bgColor?: string;
  createdAt: string;
  expiresAt: string;
  likes?: number;
  likedBy?: string[];
  views?: string[];
  reactions?: Record<string, string>;
}

export interface Reel {
  id: string;
  author: string;
  avatar: string;
  caption: string;
  videoUrl: string;
  thumbnailUrl?: string;
  musicTitle?: string;
  likes: number;
  likedBy: string[];
  views: number;
  comments: PostComment[];
  createdAt: string;
}

export interface GameRoom {
  id: string;
  gameType: 'caro3' | 'caro8' | 'rps';
  host: string;
  players: string[];
  spectators: string[];
  betXu: number;
  vsBot: boolean;
  status: 'waiting' | 'playing' | 'finished';
  turn: string;
  winner: string | null;
  isDraw: boolean;
  board: (string | null)[];
  rpsChoices?: Record<string, string>;
  round: number;
  updatedAt: number;
}

export interface GameStats {
  wins: number;
  losses: number;
  draws: number;
  reflexBest: number;
  memoryBestMs: number;
  dailyRewardDate: string;
  dailyRewardEarned: number;
}

export interface MascotState {
  pet: 'cat' | 'fox' | 'dragon' | 'bunny';
  mood: 'happy' | 'hyped' | 'chill' | 'sleepy' | 'spicy';
}

export interface OnlineUser {
  socketId: string;
  username: string;
  avatar: string;
  status?: string;
  mascot?: MascotState;
  linkedAccounts?: LinkedAccounts;
}

export interface PostComment {
  id: string;
  author: string;
  text: string;
  createdAt: string;
}

export interface Post {
  id: string;
  author: string;
  avatar: string;
  badges?: string[];
  content: string;
  imageUrl?: string;
  videoUrl?: string;
  audioUrl?: string;
  createdAt: string;
  likes: number;
  likedBy: string[];
  reactions?: Record<string, string>;
  poll?: ChatPoll;
  location?: LocationTag;
  comments: PostComment[];
}

export interface VoicePeer {
  socketId: string;
  username: string;
  muted: boolean;
  screenSharing?: boolean;
  screenStreamId?: string;
}

// ============================================================================
// R2: Battle Pass, Weekly Quests, Achievements & Smart Reminders
// ============================================================================

export interface BattlePassRewardSpec {
  type: 'xu' | 'collectible';
  amount?: number;
  itemId?: string;
  label: string;
  rarity?: string;
}

export interface BattlePassTierReward {
  tier: number;
  xpRequired: number;
  unlocked: boolean;
  freeReward: BattlePassRewardSpec;
  premiumReward: BattlePassRewardSpec;
  freeClaimed: boolean;
  premiumClaimed: boolean;
}

export interface WeeklyQuestProgress {
  id: string;
  title: string;
  field: string;
  progress: number;
  target: number;
  rewardXu: number;
  rewardXp: number;
  claimed: boolean;
}

export interface AchievementItem {
  id: string;
  title: string;
  description: string;
  metric: string;
  current: number;
  target: number;
  rewardXu: number;
  rewardXp: number;
  unlocked: boolean;
  claimed: boolean;
}

export interface SmartReminder {
  id: string;
  type: 'checkin' | 'daily_quest' | 'weekly_quest' | 'battlepass' | 'streak' | string;
  title: string;
  message: string;
  actionTab: TabId;
  priority: 'high' | 'medium' | 'low';
  dismissKey: string;
}

export interface BattlePassState {
  seasonId: string;
  seasonName: string;
  xp: number;
  tier: number;
  maxTier: number;
  xpPerTier: number;
  premiumUnlocked: boolean;
  premiumCostXu: number;
  points: number;
  tiers: BattlePassTierReward[];
  weekly: {
    weekKey: string;
    quests: WeeklyQuestProgress[];
    chainCompleted: boolean;
    chainBonusClaimed: boolean;
    chainBonusXu: number;
    chainBonusXp: number;
  };
  achievements: AchievementItem[];
  reminders: SmartReminder[];
  unclaimedCount: number;
}

// ============================================================================
// R3: Karaoke Room & WebRTC Screen Share
// ============================================================================

export interface KaraokeLyricLine {
  timeSec: number;
  text: string;
}

export interface KaraokeTrack {
  id: string;
  title: string;
  artist: string;
  audioUrl: string;
  youtubeId?: string;
  lyrics: KaraokeLyricLine[];
  durationSec: number;
  addedBy?: string;
}

export interface KaraokeRoomState {
  roomId: string;
  hostSocketId: string | null;
  hostName: string;
  lockControlsToHost: boolean;
  currentTrack: KaraokeTrack | null;
  queue: KaraokeTrack[];
  playing: boolean;
  basePositionSec: number;
  updatedAtMs: number;
  serverNowMs?: number;
  singers: string[];
  scores: Record<string, number>;
}

export interface RemoteScreenState {
  sharing: boolean;
  streamId: string;
}

// ============================================================================
// R4: Advanced AI Companion
// ============================================================================

export interface AiChatSummaryResponse {
  summary: string;
  keyTopics: string[];
  actionItems: string[];
  messageCount: number;
  mode: 'live-ai' | 'local-fallback' | string;
}

export interface AiFeedSummaryResponse {
  summary: string;
  highlights: string[];
  postCount: number;
  mode: 'live-ai' | 'local-fallback' | string;
}

export interface AiTranslateResponse {
  translatedText: string;
  detectedLang: string;
  targetLang: string;
  mode: 'live-ai' | 'local-fallback' | string;
}

export interface AiPetState {
  pet: MascotState['pet'];
  mood: MascotState['mood'];
  affection: number;
  energy: number;
  lastInteractionAt: number;
  lastLine: string;
  username?: string;
  stats?: {
    points: number;
    streak: number;
    wins: number;
    bpTier: number;
  };
}

// ============================================================================
// R5: P2P Marketplace, Gifting & Item Auctions
// ============================================================================

export interface CollectibleCatalogItem {
  id: string;
  name: string;
  type: 'frame' | 'badge' | 'collectible' | string;
  rarity: 'common' | 'rare' | 'epic' | 'legendary' | string;
  price?: number;
  source?: string;
  desc?: string;
  previewColor?: string;
  tradable?: boolean;
}

export interface InventoryItem {
  instanceId: string;
  itemId: string;
  name: string;
  type: 'frame' | 'badge' | 'collectible' | string;
  rarity: 'common' | 'rare' | 'epic' | 'legendary' | string;
  acquiredFrom: string;
  acquiredAt: number;
  escrowRef: string | null;
}

export interface MarketListing {
  id: string;
  seller: string;
  instanceId: string;
  itemId: string;
  itemName: string;
  itemType: string;
  rarity: string;
  priceXu: number;
  feeRate?: number;
  status: 'active' | 'sold' | 'cancelled' | string;
  buyer?: string | null;
  createdAt: number;
  soldAt?: number | null;
}

export interface MarketAuctionBid {
  bidder: string;
  amountXu: number;
  at: number;
}

export interface MarketAuction {
  id: string;
  seller: string;
  instanceId: string;
  itemId: string;
  itemName: string;
  itemType: string;
  rarity: string;
  startPriceXu: number;
  minIncrementXu: number;
  currentBidXu: number;
  highestBidder: string | null;
  bids: MarketAuctionBid[];
  endsAt: number;
  status: 'active' | 'settled' | 'cancelled' | string;
  winner: string | null;
  feeXu?: number;
  createdAt: number;
  settledAt?: number | null;
}

export interface MarketHistoryEntry {
  id: string;
  kind: 'gift' | 'sale' | 'auction' | string;
  itemId: string;
  itemName: string;
  instanceId: string;
  from: string;
  to: string;
  priceXu: number;
  feeXu: number;
  message?: string;
  at: number;
}

export interface MarketState {
  points: number;
  feeRate: number;
  isAuthenticated?: boolean;
  catalog: CollectibleCatalogItem[];
  inventory: InventoryItem[];
  listings: MarketListing[];
  auctions: MarketAuction[];
  history: MarketHistoryEntry[];
  onlineUsers?: string[];
}

export interface YouTubeSearchItem {
  id: string;
  title: string;
  channel: string;
  thumbnail: string;
}

export interface AutoClickConfig {
  intervalMs: number;
  button: 'left' | 'right' | 'double';
  useCoords: boolean;
  x: number;
  y: number;
}

export interface RunningApp {
  ProcessName: string;
  Id: number;
  MainWindowTitle: string;
}

declare global {
  interface Window {
    omniNative?: {
      isElectron: boolean;
      startAutoClick: (config: AutoClickConfig) => Promise<{ running: boolean }>;
      stopAutoClick: () => Promise<{ running: boolean; clickCount: number }>;
      getCursorPos: () => Promise<{ x: number; y: number }>;
      onAutoClickState: (cb: (state: { running: boolean; clickCount: number; hotkeyTriggered?: boolean }) => void) => () => void;
      startAfk: (config: { intervalSec: number; action: string }) => Promise<{ active: boolean }>;
      stopAfk: () => Promise<{ active: boolean }>;
      getRunningApps: () => Promise<RunningApp[]>;
      showNotification?: (opts: { title: string; body: string; tab?: string }) => Promise<{ shown: boolean } | void>;
      onNavigateTab?: (cb: (tab: TabId) => void) => () => void;
      getAppInfo?: () => Promise<{ version: string; serverUrl?: string; isPackaged?: boolean }>;
    };
  }
}
