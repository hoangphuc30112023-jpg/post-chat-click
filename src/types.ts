export type TabId = 'chat' | 'feed' | 'youtube' | 'live' | 'voice' | 'ai' | 'automation' | 'shop' | 'account';

export interface AppNotification {
  id: string;
  type: 'like' | 'comment' | 'gift' | 'live' | 'chat' | 'system';
  title: string;
  message: string;
  tab?: TabId;
  createdAt: string;
  read: boolean;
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
  text?: string;
  bgColor?: string;
  createdAt: string;
  expiresAt: string;
  likes?: number;
  likedBy?: string[];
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
    };
  }
}
