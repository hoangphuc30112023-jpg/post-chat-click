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
}

export interface ChatMessage {
  id: string;
  room: string;
  sender: string;
  text: string;
  imageUrl?: string;
  audioUrl?: string;
  sticker?: string;
  poll?: ChatPoll;
  location?: LocationTag;
  replyTo?: { id: string; sender: string; text: string };
  reactions?: Record<string, string>;
  expiresAt?: number;
  createdAt: string;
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
