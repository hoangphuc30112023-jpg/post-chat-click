import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import {
  Ban,
  BarChart3,
  Bookmark,
  CalendarHeart,
  Camera,
  Eye,
  Film,
  Flag,
  FolderCheck,
  FolderPlus,
  Heart,
  ImagePlus,
  Link2,
  MapPin,
  MessageSquare,
  Mic,
  Newspaper,
  Plus,
  Search,
  Share2,
  Smile,
  Sparkles,
  Square,
  Flame,
  ThumbsUp,
  Trash2,
  User,
  UserCheck,
  UserPlus,
  X,
  Youtube,
} from 'lucide-react';
import type { Socket } from 'socket.io-client';
import type { AiFeedSummaryResponse, LinkedAccounts, LocationTag, Post, Story } from '../types';
import type { ApiSettings } from './ApiHubModal';
import { AvatarView } from './AvatarView';
import { getCurrentLocationTag } from '../utils/location';
import { getAuthHeaders } from '../utils/notifications';
import { getPostShareUrl, shareOrCopy } from '../utils/share';
import { MemoriesModal } from './MemoriesModal';

const ReelsPanel = lazy(() => import('./ReelsPanel').then((m) => ({ default: m.ReelsPanel })));

interface StoryItem extends Story {
  videoUrl?: string;
  views?: string[];
  reactions?: Record<string, string>;
}

const STORY_REACTIONS = ['❤️', '😂', '😮', '🔥', '👏'];

function normalizeReaction(r?: string): string {
  if (!r) return '';
  return r === '👍' ? 'like' : r;
}

interface Props {
  socket: Socket;
  apiSettings: ApiSettings;
  username: string;
  avatar: string;
  linkedAccounts?: LinkedAccounts;
}

const REACTIONS = [
  { key: 'like', label: 'Thích', Icon: ThumbsUp },
  { key: 'love', label: 'Tim', Icon: Heart },
  { key: 'haha', label: 'Haha', Icon: Smile },
  { key: 'fire', label: 'Cháy', Icon: Flame },
];

function resizePostImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxW = 900;
        const scale = img.width > maxW ? maxW / img.width : 1;
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d')!;
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = reject;
      img.src = reader.result as string;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function readVideoFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (file.size > 10 * 1024 * 1024) {
      reject(new Error('Video tối đa 10 MB (hoặc dán link YouTube).'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error('Không đọc được file video.'));
    reader.readAsDataURL(file);
  });
}

function extractYouTubeId(url: string): string | null {
  try {
    const u = new URL(url.trim());
    if (u.hostname.includes('youtu.be')) return u.pathname.slice(1).split('/')[0];
    if (u.hostname.includes('youtube.com')) return u.searchParams.get('v');
  } catch {
    // ignore
  }
  return null;
}

export function FeedTab({ socket, apiSettings, username, avatar, linkedAccounts }: Props) {
  const [posts, setPosts] = useState<Post[]>([]);
  const [search, setSearch] = useState('');
  const [feedFilter, setFeedFilter] = useState<'all' | 'others' | 'following' | 'mine' | 'saved' | 'leaderboard'>('all');
  const [feedTypeFilter, setFeedTypeFilter] = useState<'all' | 'media' | 'poll' | 'location'>('all');
  const [leaderboard, setLeaderboard] = useState<{ topCreators: { username: string; followers: number }[]; topPosts: Post[] }>({ topCreators: [], topPosts: [] });
  const [selectedAuthor, setSelectedAuthor] = useState<string | null>(null);
  const [bookmarks, setBookmarks] = useState<string[]>([]);
  const [blockedUsers, setBlockedUsers] = useState<string[]>([]);

  const [content, setContent] = useState('');
  const [imageData, setImageData] = useState('');
  const [videoData, setVideoData] = useState('');
  const [audioData, setAudioData] = useState('');
  const [isRecording, setIsRecording] = useState(false);
  const [recordSecs, setRecordSecs] = useState(0);
  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (recordTimerRef.current) window.clearInterval(recordTimerRef.current);
      if (mediaRecRef.current && mediaRecRef.current.state === 'recording') {
        mediaRecRef.current.stop();
      }
    };
  }, []);
  const [showVideoLink, setShowVideoLink] = useState(false);
  const [showPollBuilder, setShowPollBuilder] = useState(false);
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOptions, setPollOptions] = useState<string[]>(['', '']);
  const [showLocationBox, setShowLocationBox] = useState(false);
  const [postLocation, setPostLocation] = useState<LocationTag | null>(null);
  const [locationInput, setLocationInput] = useState('');
  const [locLoading, setLocLoading] = useState(false);

  const [feedSection, setFeedSection] = useState<'posts' | 'reels'>('posts');
  const [showMemories, setShowMemories] = useState(false);

  useEffect(() => {
    const onOpenMem = () => setShowMemories(true);
    window.addEventListener('omni-open-memories', onOpenMem);
    return () => window.removeEventListener('omni-open-memories', onOpenMem);
  }, []);
  const [composerError, setComposerError] = useState('');
  const [posting, setPosting] = useState(false);

  const [commentInputs, setCommentInputs] = useState<Record<string, string>>({});
  const [shareMsg, setShareMsg] = useState('');
  const [sharedPostId, setSharedPostId] = useState<string | null>(() => {
    try {
      const pending = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('omni_pending_post') : null;
      if (pending && pending.trim()) {
        return pending.trim();
      }
    } catch {
      // ignore
    }
    return null;
  });
  const [postsLoaded, setPostsLoaded] = useState(false);
  const [savedCollectionIds, setSavedCollectionIds] = useState<Record<string, boolean>>({});
  const [savingCollectionId, setSavingCollectionId] = useState<string | null>(null);
  const sharedPostRef = useRef<HTMLDivElement | null>(null);
  const [following, setFollowing] = useState<string[]>([]);
  const [followersCount, setFollowersCount] = useState<Record<string, number>>({});
  const [stories, setStories] = useState<StoryItem[]>([]);
  const [showStoryModal, setShowStoryModal] = useState(false);
  const [storyText, setStoryText] = useState('');
  const [storyMedia, setStoryMedia] = useState('');
  const [storyVideoUrl, setStoryVideoUrl] = useState('');
  const [storyError, setStoryError] = useState('');
  const [storyBg, setStoryBg] = useState('#1d4ed8');
  const [viewingStory, setViewingStory] = useState<StoryItem | null>(null);
  const [storyReply, setStoryReply] = useState('');
  const [storyNotice, setStoryNotice] = useState('');

  // R4: Feed & Per-Post AI Summary
  const [feedSummary, setFeedSummary] = useState<AiFeedSummaryResponse | null>(null);
  const [feedSummaryLoading, setFeedSummaryLoading] = useState(false);
  const [feedSummaryError, setFeedSummaryError] = useState('');
  const [postSummaries, setPostSummaries] = useState<Record<string, AiFeedSummaryResponse>>({});
  const [postSummaryLoading, setPostSummaryLoading] = useState<Record<string, boolean>>({});

  const imageInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const storyFileRef = useRef<HTMLInputElement>(null);
  const storyVideoFileRef = useRef<HTMLInputElement>(null);

  const loadStories = () => {
    fetch(`${apiSettings.serverUrl}/api/stories`)
      .then((r) => r.json())
      .then((data) => {
        if (Array.isArray(data)) {
          setStories(data);
          setViewingStory((cur) => (cur ? data.find((s: StoryItem) => s.id === cur.id) || cur : null));
        }
      })
      .catch(() => {});
  };

  const loadFollows = () => {
    fetch(`${apiSettings.serverUrl}/api/follows?username=${encodeURIComponent(username)}`)
      .then((r) => r.json())
      .then((data) => {
        setFollowing(data.following || []);
        setFollowersCount(data.followersCount || {});
      })
      .catch(() => {});
  };

  useEffect(() => {
    try {
      const pending = sessionStorage.getItem('omni_pending_post');
      if (pending && pending.trim()) {
        sessionStorage.removeItem('omni_pending_post');
        setSharedPostId(pending.trim());
        setFeedSection('posts');
        setFeedFilter('all');
        setFeedTypeFilter('all');
        setSelectedAuthor(null);
      }
    } catch {
      // ignore
    }
    const onOpenPost = (e: Event) => {
      const detail = (e as CustomEvent<string | { postId?: string; id?: string }>).detail;
      const pid = typeof detail === 'string' ? detail : detail?.postId || detail?.id || '';
      const clean = String(pid || '').trim();
      if (!clean) return;
      try {
        if (sessionStorage.getItem('omni_pending_post') === clean) {
          sessionStorage.removeItem('omni_pending_post');
        }
      } catch {
        // ignore
      }
      setSharedPostId(clean);
      setFeedSection('posts');
      setFeedFilter('all');
      setFeedTypeFilter('all');
      setSelectedAuthor(null);
      setSearch('');
    };
    window.addEventListener('omni-open-post', onOpenPost);
    return () => window.removeEventListener('omni-open-post', onOpenPost);
  }, []);

  useEffect(() => {
    if (sharedPostId && sharedPostRef.current) {
      sharedPostRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [sharedPostId, posts.length]);

  useEffect(() => {
    fetch(`${apiSettings.serverUrl}/api/posts`)
      .then((r) => r.json())
      .then((data) => Array.isArray(data) && setPosts(data))
      .catch(() => {})
      .finally(() => setPostsLoaded(true));

    loadFollows();
    loadStories();
    fetch(`${apiSettings.serverUrl}/api/bookmarks?username=${encodeURIComponent(username)}`)
      .then((r) => r.json())
      .then((list) => Array.isArray(list) && setBookmarks(list))
      .catch(() => {});
    fetch(`${apiSettings.serverUrl}/api/blocks?username=${encodeURIComponent(username)}`)
      .then((r) => r.json())
      .then((list) => Array.isArray(list) && setBlockedUsers(list))
      .catch(() => {});
    fetch(`${apiSettings.serverUrl}/api/leaderboard`)
      .then((r) => r.json())
      .then((data) => data && setLeaderboard({ topCreators: data.topCreators || [], topPosts: data.topPosts || [] }))
      .catch(() => {});

    const onNewPost = (post: Post) => setPosts((prev) => [post, ...prev.filter((p) => p.id !== post.id)]);
    const onUpdated = (post: Post) => setPosts((prev) => prev.map((p) => (p.id === post.id ? post : p)));
    const onDeleted = (id: string) => setPosts((prev) => prev.filter((p) => p.id !== id));

    socket.on('new-post', onNewPost);
    socket.on('post-updated', onUpdated);
    socket.on('post-deleted', onDeleted);
    socket.on('follows-updated', loadFollows);
    socket.on('stories-updated', loadStories);
    return () => {
      socket.off('new-post', onNewPost);
      socket.off('post-updated', onUpdated);
      socket.off('post-deleted', onDeleted);
      socket.off('follows-updated', loadFollows);
      socket.off('stories-updated', loadStories);
    };
  }, [socket, apiSettings.serverUrl, username]);

  const handleImagePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setImageData(await resizePostImage(file));
    } catch {
      setShareMsg('⚠️ Không đọc được file ảnh.');
    }
  };

  const handleVideoPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setVideoData(await readVideoFile(file));
    } catch (err: any) {
      setShareMsg(`⚠️ ${err.message}`);
    }
  };

  const createPost = async () => {
    const validOpts = showPollBuilder ? pollOptions.map((o) => o.trim()).filter(Boolean) : [];
    const effectiveLocation = postLocation || (locationInput.trim() ? { label: locationInput.trim() } : null);
    if (!content.trim() && !imageData && !videoData.trim() && !audioData && validOpts.length < 2 && !effectiveLocation) {
      setComposerError('Vui lòng nhập nội dung hoặc đính kèm ảnh, video, ghi âm, bình chọn hoặc vị trí.');
      return;
    }
    setComposerError('');
    setPosting(true);
    const badges: string[] = [];
    if (linkedAccounts?.google) badges.push('🌐 Google');
    if (linkedAccounts?.youtube) badges.push('📺 YouTube');
    if (linkedAccounts?.gameId) badges.push(`🎮 ${linkedAccounts.gameId}`);

    try {
      const res = await fetch(`${apiSettings.serverUrl}/api/posts`, {
        method: 'POST',
        headers: getAuthHeaders(true),
        body: JSON.stringify({
          author: username,
          avatar,
          content,
          imageUrl: imageData,
          videoUrl: videoData,
          ...(audioData ? { audioUrl: audioData } : {}),
          badges,
          ...(validOpts.length >= 2 ? { poll: { question: pollQuestion.trim() || content.trim() || 'Bình chọn nhanh', options: validOpts } } : {}),
          ...(effectiveLocation ? { location: effectiveLocation } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setComposerError(data.error || 'Không thể đăng bài viết. Vui lòng thử lại.');
        return;
      }
      const created: Post = data;
      setPosts((prev) => (prev.some((p) => p.id === created.id) ? prev : [created, ...prev]));
      navigator.vibrate?.(15);
      setContent('');
      setImageData('');
      setVideoData('');
      setAudioData('');
      setShowVideoLink(false);
      setShowPollBuilder(false);
      setPollQuestion('');
      setPollOptions(['', '']);
      setShowLocationBox(false);
      setPostLocation(null);
      setLocationInput('');
      setComposerError('');
    } catch {
      setComposerError('Lỗi kết nối máy chủ. Bản nháp của bạn vẫn được giữ nguyên.');
    } finally {
      setPosting(false);
    }
  };

  const detectPostLocation = async () => {
    setLocLoading(true);
    setShowLocationBox(true);
    try {
      const loc = await getCurrentLocationTag();
      setPostLocation(loc);
      setLocationInput(loc.label);
    } catch {
      // Allow manual typing if GPS is unavailable or denied
    } finally {
      setLocLoading(false);
    }
  };

  const toggleVoiceRecord = async () => {
    if (isRecording && mediaRecRef.current) {
      mediaRecRef.current.stop();
      setIsRecording(false);
      if (recordTimerRef.current) {
        window.clearInterval(recordTimerRef.current);
        recordTimerRef.current = null;
      }
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      audioChunksRef.current = [];
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      rec.onstop = () => {
        const blob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
        const reader = new FileReader();
        reader.onload = () => setAudioData(reader.result as string);
        reader.readAsDataURL(blob);
        stream.getTracks().forEach((t) => t.stop());
      };
      rec.start();
      mediaRecRef.current = rec;
      setRecordSecs(0);
      setIsRecording(true);
      recordTimerRef.current = window.setInterval(() => setRecordSecs((s) => s + 1), 1000);
    } catch {
      setShareMsg('Không truy cập được Micro để ghi âm.');
      setTimeout(() => setShareMsg(''), 3000);
    }
  };

  const voteOnPost = async (postId: string, optionIndex: number) => {
    const res = await fetch(`${apiSettings.serverUrl}/api/posts/${postId}/vote`, {
      method: 'POST',
      headers: getAuthHeaders(true),
      body: JSON.stringify({ username, optionIndex }),
    });
    if (res.ok) {
      const updated: Post = await res.json();
      setPosts((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
    }
  };

  const deletePost = async (postId: string) => {
    const res = await fetch(`${apiSettings.serverUrl}/api/posts/${postId}?author=${encodeURIComponent(username)}`, {
      method: 'DELETE',
      headers: getAuthHeaders(true),
      body: JSON.stringify({ author: username }),
    });
    if (res.ok) {
      setPosts((prev) => prev.filter((p) => p.id !== postId));
    }
  };

  const reactToPost = async (postId: string, reaction: string) => {
    navigator.vibrate?.(10);
    const norm = normalizeReaction(reaction);
    const res = await fetch(`${apiSettings.serverUrl}/api/posts/${postId}/like`, {
      method: 'POST',
      headers: getAuthHeaders(true),
      body: JSON.stringify({ username, reaction: norm }),
    });
    if (res.ok) {
      const updated: Post = await res.json();
      setPosts((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
    }
  };

  const toggleFollow = async (targetAuthor: string) => {
    await fetch(`${apiSettings.serverUrl}/api/follows/toggle`, {
      method: 'POST',
      headers: getAuthHeaders(true),
      body: JSON.stringify({ follower: username, target: targetAuthor }),
    });
    loadFollows();
  };

  const addComment = async (postId: string) => {
    const text = commentInputs[postId];
    if (!text?.trim()) return;
    const res = await fetch(`${apiSettings.serverUrl}/api/posts/${postId}/comment`, {
      method: 'POST',
      headers: getAuthHeaders(true),
      body: JSON.stringify({ author: username, text }),
    });
    if (res.ok) {
      const updated: Post = await res.json();
      setPosts((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      setCommentInputs((prev) => ({ ...prev, [postId]: '' }));
    }
  };

  const sharedPost = sharedPostId ? posts.find((p) => p.id === sharedPostId) || null : null;

  const filteredPosts = sharedPostId
    ? sharedPost
      ? [sharedPost]
      : []
    : posts.filter((p) => {
        if (blockedUsers.includes(p.author)) return false;
        if (selectedAuthor && p.author !== selectedAuthor) return false;
        const matchesSearch =
          !search.trim() ||
          p.content.toLowerCase().includes(search.toLowerCase()) ||
          p.author.toLowerCase().includes(search.toLowerCase());
        if (!matchesSearch) return false;
        if (feedTypeFilter === 'media' && !p.imageUrl && !p.videoUrl) return false;
        if (feedTypeFilter === 'poll' && !p.poll) return false;
        if (feedTypeFilter === 'location' && !p.location) return false;
        if (feedFilter === 'others') return p.author !== username;
        if (feedFilter === 'following') return following.includes(p.author);
        if (feedFilter === 'mine') return p.author === username;
        if (feedFilter === 'saved') return bookmarks.includes(p.id);
        return true;
      });

  const savePostToCollection = async (post: Post) => {
    const hasAuth = Boolean(localStorage.getItem('omni_token') || localStorage.getItem('omni_auth_token'));
    if (!hasAuth) {
      setShareMsg('Vui lòng đăng nhập tài khoản để lưu bài viết vào Bộ sưu tập.');
      setTimeout(() => setShareMsg(''), 3000);
      return;
    }
    if (savingCollectionId === post.id) return;
    setSavingCollectionId(post.id);
    try {
      const res = await fetch(`${apiSettings.serverUrl}/api/workspace/collections`, {
        method: 'POST',
        headers: getAuthHeaders(true),
        body: JSON.stringify({
          type: 'post',
          folder: 'Yêu thích',
          title: `Bài viết của ${post.author}`,
          content:
            (post.content || '').trim().slice(0, 500) ||
            (post.imageUrl ? '[Bài viết có ảnh]' : post.videoUrl ? '[Bài viết có video]' : 'Bài viết từ Bảng tin'),
          url: getPostShareUrl(post.id),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setShareMsg(data.error || 'Không thể lưu vào Bộ sưu tập.');
        setTimeout(() => setShareMsg(''), 2800);
        return;
      }
      setSavedCollectionIds((prev) => ({ ...prev, [post.id]: true }));
      setShareMsg('Đã lưu vào Bộ sưu tập (Yêu thích)!');
      setTimeout(() => setShareMsg(''), 2500);
    } catch {
      setShareMsg('Lỗi kết nối khi lưu vào Bộ sưu tập.');
      setTimeout(() => setShareMsg(''), 2500);
    } finally {
      setSavingCollectionId(null);
    }
  };

  const toggleBookmark = async (postId: string) => {
    const res = await fetch(`${apiSettings.serverUrl}/api/bookmarks/toggle`, {
      method: 'POST',
      headers: getAuthHeaders(true),
      body: JSON.stringify({ username, postId }),
    });
    const data = await res.json();
    if (Array.isArray(data.bookmarks)) setBookmarks(data.bookmarks);
  };

  const reportPost = async (postId: string) => {
    await fetch(`${apiSettings.serverUrl}/api/posts/${postId}/report`, {
      method: 'POST',
      headers: getAuthHeaders(true),
      body: JSON.stringify({ reporter: username }),
    });
    setShareMsg('Đã gửi báo cáo bài viết.');
    setTimeout(() => setShareMsg(''), 2500);
  };

  const blockAuthor = async (target: string) => {
    const res = await fetch(`${apiSettings.serverUrl}/api/blocks/toggle`, {
      method: 'POST',
      headers: getAuthHeaders(true),
      body: JSON.stringify({ blocker: username, target }),
    });
    const data = await res.json();
    if (Array.isArray(data.blocks)) {
      setBlockedUsers(data.blocks);
      setShareMsg(`Đã chặn ${target}.`);
      setTimeout(() => setShareMsg(''), 2500);
    }
  };

  const openStory = async (st: StoryItem) => {
    setViewingStory(st);
    setStoryNotice('');
    try {
      const res = await fetch(`${apiSettings.serverUrl}/api/stories/${encodeURIComponent(st.id)}/view`, {
        method: 'POST',
        headers: getAuthHeaders(true),
        body: JSON.stringify({ username }),
      });
      if (res.ok) {
        const updated: StoryItem = await res.json();
        setViewingStory(updated);
        setStories((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      }
    } catch {
      // ignore offline error
    }
  };

  const reactToStory = async (storyId: string, reaction: string) => {
    try {
      const res = await fetch(`${apiSettings.serverUrl}/api/stories/${encodeURIComponent(storyId)}/react`, {
        method: 'POST',
        headers: getAuthHeaders(true),
        body: JSON.stringify({ username, reaction }),
      });
      if (res.ok) {
        const updated: StoryItem = await res.json();
        setViewingStory(updated);
        setStories((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      }
    } catch {
      // ignore
    }
  };

  const createStory = async () => {
    if (!storyMedia && !storyVideoUrl.trim() && !storyText.trim()) {
      setStoryError('Vui lòng nhập nội dung, chọn ảnh hoặc video cho Tin 24h.');
      return;
    }
    setStoryError('');
    try {
      const res = await fetch(`${apiSettings.serverUrl}/api/stories`, {
        method: 'POST',
        headers: getAuthHeaders(true),
        body: JSON.stringify({
          author: username,
          avatar,
          mediaUrl: storyMedia,
          ...(storyVideoUrl.trim() ? { videoUrl: storyVideoUrl.trim() } : {}),
          text: storyText,
          bgColor: storyBg,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setStoryError(data.error || 'Không thể đăng Tin 24h.');
        return;
      }
      setStoryText('');
      setStoryMedia('');
      setStoryVideoUrl('');
      setStoryError('');
      setShowStoryModal(false);
      loadStories();
    } catch {
      setStoryError('Lỗi kết nối máy chủ.');
    }
  };

  const summarizeFeed = async () => {
    if (feedSummaryLoading) return;
    setFeedSummaryLoading(true);
    setFeedSummaryError('');
    try {
      const res = await fetch(`${apiSettings.serverUrl}/api/ai/summarize-feed`, {
        method: 'POST',
        headers: getAuthHeaders(true),
        body: JSON.stringify({ username, limit: 10 }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedSummaryError(data.error || 'Không thể tóm tắt bảng tin.');
        return;
      }
      setFeedSummary(data as AiFeedSummaryResponse);
    } catch {
      setFeedSummaryError('Lỗi kết nối khi tóm tắt bảng tin.');
    } finally {
      setFeedSummaryLoading(false);
    }
  };

  const summarizePost = async (postId: string) => {
    if (postSummaryLoading[postId]) return;
    setPostSummaryLoading((prev) => ({ ...prev, [postId]: true }));
    try {
      const res = await fetch(`${apiSettings.serverUrl}/api/ai/summarize-feed`, {
        method: 'POST',
        headers: getAuthHeaders(true),
        body: JSON.stringify({ postId, username }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.summary) {
        setPostSummaries((prev) => ({ ...prev, [postId]: data as AiFeedSummaryResponse }));
      } else {
        setShareMsg(data.error || 'Không thể tóm tắt bài viết.');
        setTimeout(() => setShareMsg(''), 2500);
      }
    } catch {
      setShareMsg('Lỗi kết nối khi tóm tắt bài viết.');
      setTimeout(() => setShareMsg(''), 2500);
    } finally {
      setPostSummaryLoading((prev) => {
        const next = { ...prev };
        delete next[postId];
        return next;
      });
    }
  };

  return (
    <div style={{ width: '100%', maxWidth: 640, minWidth: 0, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Feed Section Sub-switcher: Bài viết | Reels */}
      <div className="tab-strip" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <button
            className={`tab-item ${feedSection === 'posts' ? 'active' : ''}`}
            onClick={() => setFeedSection('posts')}
          >
            <Newspaper size={15} /> Bài viết
          </button>
          <button
            className={`tab-item ${feedSection === 'reels' ? 'active' : ''}`}
            onClick={() => setFeedSection('reels')}
          >
            <Film size={15} /> Reels
          </button>
        </div>
        {feedSection === 'posts' && (
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 4 }}>
            <button
              className="btn btn-secondary"
              style={{ padding: '5px 10px', fontSize: 12 }}
              onClick={() => setShowMemories(true)}
            >
              <CalendarHeart size={13} color="#f472b6" /> Kỷ niệm
            </button>
            <button
              className="btn btn-secondary"
              style={{ padding: '5px 10px', fontSize: 12 }}
              disabled={feedSummaryLoading}
              onClick={() => void summarizeFeed()}
            >
              <Sparkles size={13} color="#a5b4fc" /> {feedSummaryLoading ? 'Đang tóm tắt...' : 'Tóm tắt Bảng tin'}
            </button>
          </div>
        )}
      </div>

      {feedSection === 'reels' ? (
        <Suspense
          fallback={
            <div className="card" style={{ textAlign: 'center', color: 'var(--text-secondary)', padding: 28 }}>
              Đang mở trình phát Reels...
            </div>
          }
        >
          <ReelsPanel
            serverUrl={apiSettings.serverUrl}
            username={username}
            avatar={avatar}
            socket={socket}
            onOpenProfile={(author) => window.dispatchEvent(new CustomEvent('omni-open-profile', { detail: author }))}
          />
        </Suspense>
      ) : (
        <>
      {shareMsg && <div className="badge badge-green">{shareMsg}</div>}

      {(feedSummary || feedSummaryError) && (
        <div
          className="card"
          style={{
            background: 'rgba(99, 102, 241, 0.12)',
            border: '1px solid rgba(99, 102, 241, 0.35)',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
            wordBreak: 'break-word',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <Sparkles size={15} color="#a5b4fc" />
              <strong style={{ fontSize: 13.5 }}>Tóm tắt Bảng tin AI</strong>
              {feedSummary && (
                <span className={`badge ${feedSummary.mode === 'local-fallback' ? '' : 'badge-green'}`} style={{ fontSize: 10.5 }}>
                  {feedSummary.mode === 'local-fallback' ? 'local-fallback' : 'AI'} · {feedSummary.postCount} bài
                </span>
              )}
            </div>
            <button
              className="ghost-btn"
              style={{ padding: 3 }}
              aria-label="Đóng tóm tắt bảng tin"
              onClick={() => {
                setFeedSummary(null);
                setFeedSummaryError('');
              }}
            >
              <X size={14} />
            </button>
          </div>
          {feedSummaryError && <div style={{ fontSize: 12.5, color: '#fca5a5' }}>⚠️ {feedSummaryError}</div>}
          {feedSummary && (
            <>
              <div style={{ fontSize: 13, lineHeight: 1.5 }}>{feedSummary.summary}</div>
              {Array.isArray(feedSummary.highlights) && feedSummary.highlights.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--text-secondary)' }}>Điểm nhấn nổi bật:</div>
                  {feedSummary.highlights.map((h, idx) => (
                    <div key={idx} style={{ fontSize: 12.5, paddingLeft: 8, borderLeft: '2px solid rgba(165, 180, 252, 0.5)' }}>
                      • {h}
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Stories 24h Strip */}
      <div style={{ display: 'flex', gap: 10, overflowX: 'auto', paddingBottom: 4 }}>
        <div
          onClick={() => {
            setStoryError('');
            setShowStoryModal(true);
          }}
          style={{
            width: 96,
            height: 142,
            borderRadius: 12,
            background: 'var(--bg-card)',
            border: '1px solid var(--border)',
            flexShrink: 0,
            cursor: 'pointer',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 8,
            padding: 8,
            textAlign: 'center',
          }}
        >
          <div style={{ width: 36, height: 36, borderRadius: '50%', background: 'var(--accent)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Plus size={18} />
          </div>
          <span style={{ fontSize: 12, fontWeight: 600 }}>Tạo tin 24h</span>
        </div>

        {stories.map((st) => (
          <div
            key={st.id}
            onClick={() => void openStory(st)}
            style={{
              width: 96,
              height: 142,
              borderRadius: 12,
              background: st.mediaUrl ? `url(${st.mediaUrl}) center/cover` : st.bgColor || '#1d4ed8',
              border: '2px solid var(--accent)',
              flexShrink: 0,
              cursor: 'pointer',
              position: 'relative',
              overflow: 'hidden',
              display: 'flex',
              alignItems: 'flex-end',
              padding: 8,
            }}
          >
            <div style={{ position: 'absolute', top: 6, left: 6 }}>
              <AvatarView avatar={st.avatar} name={st.author} size={26} />
            </div>
            {st.videoUrl && (
              <div style={{ position: 'absolute', top: 6, right: 6, background: 'rgba(0,0,0,0.6)', borderRadius: 6, padding: '2px 5px', color: '#fff', display: 'flex', alignItems: 'center' }}>
                <Film size={11} />
              </div>
            )}
            <div style={{ fontSize: 11.5, fontWeight: 700, color: '#fff', textShadow: '0 1px 4px rgba(0,0,0,0.8)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', width: '100%' }}>
              {st.author}
            </div>
          </div>
        ))}
      </div>

      {/* Create Story Modal */}
      {showStoryModal && (
        <div className="modal-backdrop" onClick={() => setShowStoryModal(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong>Tạo tin 24h (Story)</strong>
              <button className="ghost-btn" aria-label="Đóng tạo Tin 24h" onClick={() => setShowStoryModal(false)}><X size={16} /></button>
            </div>
            {storyError && <div className="badge badge-red" style={{ padding: '7px 10px' }}>{storyError}</div>}
            <textarea
              className="textarea"
              rows={3}
              placeholder="Viết nội dung tin ngắn..."
              value={storyText}
              onChange={(e) => setStoryText(e.target.value)}
            />
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Màu nền:</span>
              {['#1d4ed8', '#15803d', '#b91c1c', '#7c2d12', '#334155'].map((c) => (
                <button
                  key={c}
                  onClick={() => setStoryBg(c)}
                  style={{ width: 22, height: 22, borderRadius: '50%', background: c, border: storyBg === c ? '2px solid #fff' : 'none', cursor: 'pointer' }}
                />
              ))}
            </div>
            {storyMedia && <img src={storyMedia} alt="story" style={{ maxHeight: 180, objectFit: 'cover', borderRadius: 8 }} />}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <input
                className="input"
                style={{ fontSize: 12.5, padding: '6px 10px' }}
                placeholder="Link video Story tuỳ chọn (https://...mp4) hoặc chọn file bên dưới"
                value={storyVideoUrl.startsWith('data:video/') ? '[Đã chọn video từ thiết bị]' : storyVideoUrl}
                onChange={(e) => setStoryVideoUrl(e.target.value)}
                disabled={storyVideoUrl.startsWith('data:video/')}
              />
              {storyVideoUrl && (
                <div style={{ position: 'relative' }}>
                  <video src={storyVideoUrl} controls muted playsInline style={{ width: '100%', maxHeight: 150, borderRadius: 8 }} />
                  <button
                    className="btn btn-danger"
                    style={{ position: 'absolute', top: 6, right: 6, padding: '3px 7px' }}
                    onClick={() => setStoryVideoUrl('')}
                  >
                    <X size={12} />
                  </button>
                </div>
              )}
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', gap: 6 }}>
                <button className="btn btn-secondary" onClick={() => storyFileRef.current?.click()}>
                  <ImagePlus size={15} /> Chọn ảnh
                </button>
                <button className="btn btn-secondary" onClick={() => storyVideoFileRef.current?.click()}>
                  <Film size={15} /> Chọn video
                </button>
              </div>
              <input
                ref={storyFileRef}
                type="file"
                accept="image/*"
                style={{ display: 'none' }}
                onChange={async (e) => {
                  const inputEl = e.currentTarget;
                  const f = inputEl.files?.[0];
                  if (!f) return;
                  try {
                    setStoryMedia(await resizePostImage(f));
                    setStoryError('');
                  } catch {
                    setStoryError('Không đọc được file ảnh.');
                  } finally {
                    inputEl.value = '';
                  }
                }}
              />
              <input
                ref={storyVideoFileRef}
                type="file"
                accept="video/*"
                style={{ display: 'none' }}
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  try {
                    setStoryVideoUrl(await readVideoFile(f));
                    setStoryError('');
                  } catch (err: any) {
                    setStoryError(err?.message || 'Không đọc được file video.');
                  }
                }}
              />
              <button className="btn" onClick={() => void createStory()}>Đăng tin 24h</button>
            </div>
          </div>
        </div>
      )}

      {/* View Story Modal */}
      {viewingStory && (
        <div className="modal-backdrop" onClick={() => setViewingStory(null)}>
          <div className="modal" style={{ width: 390, padding: 0, overflow: 'hidden' }} onClick={(e) => e.stopPropagation()}>
            <div style={{ padding: '10px 14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <AvatarView avatar={viewingStory.avatar} name={viewingStory.author} size={28} />
                <div>
                  <strong style={{ display: 'block', lineHeight: 1.2 }}>{viewingStory.author}</strong>
                  <span style={{ fontSize: 11, color: 'var(--text-secondary)', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <Eye size={11} /> {viewingStory.views?.length || 0} lượt xem
                  </span>
                </div>
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                {viewingStory.author === username && (
                  <button
                    className="ghost-btn"
                    onClick={async () => {
                      await fetch(`${apiSettings.serverUrl}/api/stories/${viewingStory.id}?author=${encodeURIComponent(username)}`, {
                        method: 'DELETE',
                        headers: getAuthHeaders(true),
                        body: JSON.stringify({ author: username }),
                      });
                      setViewingStory(null);
                      loadStories();
                    }}
                  >
                    <Trash2 size={15} />
                  </button>
                )}
                <button className="ghost-btn" onClick={() => setViewingStory(null)}><X size={16} /></button>
              </div>
            </div>
            <div
              style={{
                minHeight: 360,
                background: viewingStory.bgColor || '#1d4ed8',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                padding: 20,
                textAlign: 'center',
                gap: 12,
              }}
            >
              {viewingStory.videoUrl && (
                <video src={viewingStory.videoUrl} controls playsInline autoPlay style={{ maxWidth: '100%', maxHeight: 320, borderRadius: 10 }} />
              )}
              {viewingStory.mediaUrl && <img src={viewingStory.mediaUrl} alt="story" style={{ maxWidth: '100%', maxHeight: 320, borderRadius: 10 }} />}
              {viewingStory.text && <div style={{ fontSize: 18, fontWeight: 700, color: '#fff' }}>{viewingStory.text}</div>}
            </div>
            <div style={{ padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 8, borderTop: '1px solid var(--border)' }}>
              {storyNotice && <div className="badge badge-green" style={{ fontSize: 11.5 }}>{storyNotice}</div>}

              {/* Quick Emoji Reactions on Story */}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 4 }}>
                <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                  {STORY_REACTIONS.map((emoji) => {
                    const myReact = viewingStory.reactions?.[username] === emoji;
                    const count = Object.values(viewingStory.reactions || {}).filter((r) => r === emoji).length;
                    return (
                      <button
                        key={emoji}
                        className={`btn ${myReact ? '' : 'btn-secondary'}`}
                        style={{ padding: '4px 8px', fontSize: 13 }}
                        onClick={() => void reactToStory(viewingStory.id, emoji)}
                      >
                        {emoji}{count > 0 ? ` ${count}` : ''}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <button
                  className={`btn ${(viewingStory.likedBy || []).includes(username) ? 'btn-danger' : 'btn-secondary'}`}
                  style={{ padding: '6px 10px', fontSize: 12 }}
                  onClick={async () => {
                    const res = await fetch(`${apiSettings.serverUrl}/api/stories/${viewingStory.id}/like`, {
                      method: 'POST',
                      headers: getAuthHeaders(true),
                      body: JSON.stringify({ username }),
                    });
                    if (res.ok) {
                      const updated: StoryItem = await res.json();
                      setViewingStory(updated);
                      loadStories();
                    }
                  }}
                >
                  <Heart size={14} /> {viewingStory.likes || 0}
                </button>
                <input
                  className="input"
                  style={{ flex: 1, padding: '6px 10px', fontSize: 12.5 }}
                  placeholder={`Trả lời tin của ${viewingStory.author}...`}
                  value={storyReply}
                  onChange={(e) => setStoryReply(e.target.value)}
                  onKeyDown={async (e) => {
                    if (e.key === 'Enter' && storyReply.trim()) {
                      const res = await fetch(`${apiSettings.serverUrl}/api/stories/${viewingStory.id}/reply`, {
                        method: 'POST',
                        headers: getAuthHeaders(true),
                        body: JSON.stringify({ sender: username, text: storyReply }),
                      });
                      if (res.ok) {
                        setStoryReply('');
                        setStoryNotice(`Đã gửi trả lời tới ${viewingStory.author}!`);
                        setTimeout(() => setStoryNotice(''), 2500);
                      }
                    }
                  }}
                />
                <button
                  className="btn"
                  style={{ padding: '6px 10px', fontSize: 12 }}
                  onClick={async () => {
                    if (!storyReply.trim()) return;
                    const res = await fetch(`${apiSettings.serverUrl}/api/stories/${viewingStory.id}/reply`, {
                      method: 'POST',
                      headers: getAuthHeaders(true),
                      body: JSON.stringify({ sender: username, text: storyReply }),
                    });
                    if (res.ok) {
                      setStoryReply('');
                      setStoryNotice(`Đã gửi trả lời tới ${viewingStory.author}!`);
                      setTimeout(() => setStoryNotice(''), 2500);
                    }
                  }}
                >
                  Gửi
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Composer UI */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
          <AvatarView avatar={avatar} name={username} size={36} />
          <textarea
            className="textarea"
            rows={2}
            style={{ border: 'none', background: 'var(--bg-input)', borderRadius: 12 }}
            placeholder={`${username} ơi, bạn đang nghĩ gì thế?`}
            value={content}
            onChange={(e) => setContent(e.target.value)}
          />
        </div>

        {imageData && (
          <div style={{ position: 'relative', display: 'inline-block', maxWidth: '100%' }}>
            <img
              src={imageData}
              alt="preview"
              style={{ maxHeight: 280, borderRadius: 10, border: '1px solid var(--border)', display: 'block', maxWidth: '100%' }}
            />
            <button
              className="btn btn-danger"
              style={{ position: 'absolute', top: 8, right: 8, padding: '4px 8px' }}
              onClick={() => setImageData('')}
            >
              <X size={14} />
            </button>
          </div>
        )}

        {videoData && (
          <div style={{ position: 'relative' }}>
            {extractYouTubeId(videoData) ? (
              <div className="badge badge-green">
                <Youtube size={14} /> Đã gắn video YouTube: {videoData}
              </div>
            ) : (
              <video src={videoData} controls style={{ width: '100%', maxHeight: 260, borderRadius: 10 }} />
            )}
            <button
              className="btn btn-danger"
              style={{ position: 'absolute', top: 8, right: 8, padding: '4px 8px' }}
              onClick={() => setVideoData('')}
            >
              <X size={14} />
            </button>
          </div>
        )}

        {showVideoLink && !videoData && (
          <input
            className="input"
            placeholder="Dán link YouTube hoặc link video..."
            value={videoData}
            onChange={(e) => setVideoData(e.target.value)}
          />
        )}

        {showPollBuilder && (
          <div style={{ background: 'var(--bg-input)', border: '1px solid var(--border)', borderRadius: 10, padding: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: 12.5, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}>
                <BarChart3 size={14} color="#a855f7" /> Tạo bình chọn
              </span>
              <button className="ghost-btn" style={{ padding: 2 }} onClick={() => setShowPollBuilder(false)}>
                <X size={13} />
              </button>
            </div>
            <input
              className="input"
              style={{ padding: '6px 10px', fontSize: 12.5 }}
              placeholder="Câu hỏi bình chọn..."
              value={pollQuestion}
              onChange={(e) => setPollQuestion(e.target.value)}
            />
            {pollOptions.map((opt, idx) => (
              <input
                key={idx}
                className="input"
                style={{ padding: '6px 10px', fontSize: 12.5 }}
                placeholder={`Lựa chọn ${idx + 1}...`}
                value={opt}
                onChange={(e) => setPollOptions((prev) => prev.map((v, i) => (i === idx ? e.target.value : v)))}
              />
            ))}
            {pollOptions.length < 4 && (
              <button
                className="ghost-btn"
                style={{ alignSelf: 'flex-start', fontSize: 12, padding: '3px 8px' }}
                onClick={() => setPollOptions((prev) => [...prev, ''])}
              >
                <Plus size={12} /> Thêm lựa chọn
              </button>
            )}
          </div>
        )}

        {showLocationBox && (
          <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
            <MapPin size={15} color="#10b981" />
            <input
              className="input"
              style={{ flex: 1, minWidth: 180, padding: '6px 10px', fontSize: 12.5 }}
              placeholder={locLoading ? 'Đang lấy vị trí GPS...' : 'Nhập tên địa điểm (vd: Quận 1, TP.HCM)...'}
              value={locationInput}
              onChange={(e) => {
                setLocationInput(e.target.value);
                setPostLocation(e.target.value.trim() ? { label: e.target.value } : null);
              }}
            />
            <button className="btn btn-secondary" style={{ padding: '5px 9px', fontSize: 12 }} onClick={detectPostLocation}>
              Lấy GPS
            </button>
            <button className="ghost-btn" style={{ padding: 4 }} onClick={() => { setShowLocationBox(false); setPostLocation(null); setLocationInput(''); }}>
              <X size={13} />
            </button>
          </div>
        )}

        {audioData && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: 'var(--bg-input)', padding: '8px 10px', borderRadius: 10, border: '1px solid var(--border)' }}>
            <audio controls src={audioData} style={{ flex: 1, height: 34 }} />
            <button className="ghost-btn" style={{ padding: 4 }} onClick={() => setAudioData('')} title="Xóa ghi âm">
              <X size={14} />
            </button>
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, flexWrap: 'wrap', borderTop: '1px solid var(--border)', paddingTop: 8 }}>
          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
            <button className="ghost-btn" onClick={() => cameraInputRef.current?.click()}>
              <Camera size={16} color="#38bdf8" /> Chụp ảnh
            </button>
            <button className="ghost-btn" onClick={() => imageInputRef.current?.click()}>
              <ImagePlus size={16} color="#4ade80" /> Ảnh
            </button>
            <button className="ghost-btn" onClick={() => videoInputRef.current?.click()}>
              <Film size={16} color="#f87171" /> Video
            </button>
            <button className="ghost-btn" onClick={() => setShowVideoLink(!showVideoLink)}>
              <Link2 size={16} color="#60a5fa" /> Link
            </button>
            <button className={`ghost-btn ${showPollBuilder ? 'active' : ''}`} onClick={() => setShowPollBuilder((v) => !v)}>
              <BarChart3 size={16} color="#a855f7" /> Bình chọn
            </button>
            <button className={`ghost-btn ${showLocationBox ? 'active' : ''}`} onClick={detectPostLocation}>
              <MapPin size={16} color="#10b981" /> Vị trí
            </button>
            <button
              className={`ghost-btn ${isRecording ? 'active' : ''}`}
              style={isRecording ? { color: '#ef4444' } : undefined}
              onClick={toggleVoiceRecord}
            >
              {isRecording ? <Square size={15} color="#ef4444" /> : <Mic size={16} color="#f59e0b" />}
              {isRecording ? `Dừng (${Math.floor(recordSecs / 60)}:${String(recordSecs % 60).padStart(2, '0')})` : 'Ghi âm'}
            </button>
          </div>

          <input ref={cameraInputRef} type="file" accept="image/*" capture="environment" style={{ display: 'none' }} onChange={handleImagePick} />
          <input ref={imageInputRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={handleImagePick} />
          <input ref={videoInputRef} type="file" accept="video/*" style={{ display: 'none' }} onChange={handleVideoPick} />

          <button className="btn" disabled={posting} onClick={() => void createPost()}>
            {posting ? 'Đang đăng...' : 'Đăng'}
          </button>
        </div>

        {composerError && (
          <div className="badge badge-red" style={{ padding: '8px 10px', fontSize: 12.5 }}>
            {composerError}
          </div>
        )}
      </div>

      {/* Viewing specific author banner */}
      {selectedAuthor && (
        <div className="card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderColor: 'var(--accent)' }}>
          <div>
            <strong style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <User size={15} /> Đang xem bài đăng của {selectedAuthor}
            </strong>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              {followersCount[selectedAuthor] || 0} người theo dõi
            </div>
          </div>
          <button className="ghost-btn" onClick={() => setSelectedAuthor(null)}>
            <X size={14} /> Đóng
          </button>
        </div>
      )}

      {/* Clean Underline Tabs + Search */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div className="tab-strip">
          <button className={`tab-item ${feedFilter === 'all' ? 'active' : ''}`} onClick={() => { setSelectedAuthor(null); setFeedFilter('all'); }}>
            Tất cả
          </button>
          <button className={`tab-item ${feedFilter === 'others' ? 'active' : ''}`} onClick={() => { setSelectedAuthor(null); setFeedFilter('others'); }}>
            Mọi người
          </button>
          <button className={`tab-item ${feedFilter === 'following' ? 'active' : ''}`} onClick={() => { setSelectedAuthor(null); setFeedFilter('following'); }}>
            Đang theo dõi
          </button>
          <button className={`tab-item ${feedFilter === 'mine' ? 'active' : ''}`} onClick={() => { setSelectedAuthor(null); setFeedFilter('mine'); }}>
            Của tôi
          </button>
          <button className={`tab-item ${feedFilter === 'saved' ? 'active' : ''}`} onClick={() => { setSelectedAuthor(null); setFeedFilter('saved'); }}>
            Đã lưu ({bookmarks.length})
          </button>
          <button
            className={`tab-item ${feedFilter === 'leaderboard' ? 'active' : ''}`}
            onClick={() => {
              setSelectedAuthor(null);
              setFeedFilter('leaderboard');
              fetch(`${apiSettings.serverUrl}/api/leaderboard`)
                .then((r) => r.json())
                .then((data) => data && setLeaderboard({ topCreators: data.topCreators || [], topPosts: data.topPosts || [] }))
                .catch(() => {});
            }}
          >
            Xếp hạng
          </button>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flex: '1 1 150px', minWidth: 0, maxWidth: 240 }}>
          <Search size={14} color="var(--text-secondary)" style={{ flexShrink: 0 }} />
          <input
            className="input"
            style={{ padding: '6px 10px', fontSize: 12.5, minWidth: 0 }}
            placeholder="Tìm kiếm..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      {feedFilter !== 'leaderboard' && (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
          {[
            { id: 'all', label: 'Mọi loại' },
            { id: 'media', label: 'Ảnh / Video' },
            { id: 'poll', label: 'Bình chọn' },
            { id: 'location', label: 'Vị trí' },
          ].map((opt) => (
            <button
              key={opt.id}
              className={`btn ${feedTypeFilter === opt.id ? '' : 'btn-secondary'}`}
              style={{ padding: '4px 10px', fontSize: 11.5 }}
              onClick={() => setFeedTypeFilter(opt.id as 'all' | 'media' | 'poll' | 'location')}
            >
              {opt.label}
            </button>
          ))}
        </div>
      )}

      {feedFilter === 'leaderboard' && (
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ fontWeight: 700, fontSize: 15 }}>Top Tác Giả Nổi Bật</div>
          {leaderboard.topCreators.length === 0 ? (
            <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>Chưa có dữ liệu xếp hạng.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {leaderboard.topCreators.map((c, idx) => (
                <div key={c.username} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'var(--bg-input)', padding: '8px 12px', borderRadius: 8 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <strong style={{ color: 'var(--accent)', width: 22 }}>#{idx + 1}</strong>
                    <AvatarView name={c.username} size={28} />
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 13.5 }}>{c.username}</div>
                      <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>{c.followers} người theo dõi</div>
                    </div>
                  </div>
                  {c.username !== username && (
                    <button className="btn btn-secondary" style={{ padding: '4px 10px', fontSize: 12 }} onClick={() => toggleFollow(c.username)}>
                      {following.includes(c.username) ? 'Đang theo dõi' : 'Follow'}
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {sharedPostId && (
        <div
          className="card"
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
            borderColor: 'var(--accent)',
            background: 'rgba(56, 189, 248, 0.08)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <strong style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13.5 }}>
              <Share2 size={15} color="var(--accent)" /> Đang xem bài viết được chia sẻ
            </strong>
            <button className="btn btn-secondary" style={{ padding: '4px 10px', fontSize: 12 }} onClick={() => setSharedPostId(null)}>
              Xem tất cả
            </button>
          </div>
          {!sharedPost && postsLoaded && (
            <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
              Bài viết được chia sẻ không còn tồn tại hoặc đã bị xóa.
            </div>
          )}
          {!sharedPost && !postsLoaded && (
            <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
              Đang tải bài viết được chia sẻ...
            </div>
          )}
        </div>
      )}

      {!sharedPostId && feedFilter !== 'leaderboard' && filteredPosts.length === 0 && (
        <div className="card" style={{ textAlign: 'center', color: 'var(--text-secondary)' }}>
          Chưa có bài đăng nào trong mục này.
        </div>
      )}

      {feedFilter !== 'leaderboard' && filteredPosts.map((post) => {
        const myReaction = normalizeReaction(post.reactions?.[username] || (post.likedBy.includes(username) ? 'like' : ''));
        const isFollowing = following.includes(post.author);
        const followerTotal = followersCount[post.author] || 0;
        const ytId = post.videoUrl ? extractYouTubeId(post.videoUrl) : null;
        const isHighlightedShared = sharedPostId === post.id;

        return (
          <div
            key={post.id}
            ref={isHighlightedShared ? sharedPostRef : undefined}
            className="card"
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
              minWidth: 0,
              borderColor: isHighlightedShared ? 'var(--accent)' : undefined,
              boxShadow: isHighlightedShared ? '0 0 0 1px var(--accent)' : undefined,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8, flexWrap: 'wrap' }}>
              <div
                style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer', minWidth: 0, flex: '1 1 180px' }}
                onClick={() => setSelectedAuthor(post.author)}
                title="Bấm để xem tất cả bài của tác giả này"
              >
                <span
                  onClick={(e) => {
                    e.stopPropagation();
                    window.dispatchEvent(new CustomEvent('omni-open-profile', { detail: post.author }));
                  }}
                  title={`Xem hồ sơ ${post.author}`}
                >
                  <AvatarView avatar={post.avatar} name={post.author} size={38} />
                </span>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <span style={{ fontWeight: 700 }}>{post.author}</span>
                    {post.badges?.map((b) => (
                      <span key={b} className="badge" style={{ fontSize: 10 }}>{b}</span>
                    ))}
                    <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>· {followerTotal} người theo dõi</span>
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                    {new Date(post.createdAt).toLocaleString('vi-VN')}
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                {post.author !== username && (
                  <>
                    <button
                      className={`btn ${isFollowing ? 'btn-success' : 'btn-secondary'}`}
                      style={{ padding: '5px 10px', fontSize: 12 }}
                      onClick={() => toggleFollow(post.author)}
                    >
                      {isFollowing ? <UserCheck size={13} /> : <UserPlus size={13} />}
                      {isFollowing ? 'Đang theo dõi' : 'Follow'}
                    </button>
                    <button className="ghost-btn" style={{ padding: 5 }} onClick={() => reportPost(post.id)} title="Báo cáo bài viết">
                      <Flag size={13} />
                    </button>
                    <button className="ghost-btn" style={{ padding: 5 }} onClick={() => blockAuthor(post.author)} title={`Chặn ${post.author}`}>
                      <Ban size={13} />
                    </button>
                  </>
                )}
                {post.author === username && (
                  <button className="btn btn-secondary" style={{ padding: '5px 8px' }} onClick={() => deletePost(post.id)} title="Xóa bài">
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
            </div>

            {post.content && <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.5, wordBreak: 'break-word', overflowWrap: 'anywhere' }}>{post.content}</div>}

            {postSummaries[post.id] && (
              <div
                style={{
                  background: 'rgba(99, 102, 241, 0.1)',
                  border: '1px solid rgba(99, 102, 241, 0.32)',
                  borderRadius: 10,
                  padding: '8px 10px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 5,
                  fontSize: 12.5,
                  wordBreak: 'break-word',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                    <Sparkles size={13} color="#a5b4fc" />
                    <strong>Tóm tắt bài viết</strong>
                    <span className={`badge ${postSummaries[post.id].mode === 'local-fallback' ? '' : 'badge-green'}`} style={{ fontSize: 10 }}>
                      {postSummaries[post.id].mode === 'local-fallback' ? 'local-fallback' : 'AI'}
                    </span>
                  </div>
                  <button
                    className="ghost-btn"
                    style={{ padding: 2 }}
                    aria-label="Đóng tóm tắt bài viết"
                    onClick={() =>
                      setPostSummaries((prev) => {
                        const next = { ...prev };
                        delete next[post.id];
                        return next;
                      })
                    }
                  >
                    <X size={13} />
                  </button>
                </div>
                <div style={{ lineHeight: 1.45 }}>{postSummaries[post.id].summary}</div>
                {Array.isArray(postSummaries[post.id].highlights) && postSummaries[post.id].highlights.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                    {postSummaries[post.id].highlights.map((h, i) => (
                      <div key={i} style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                        • {h}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {post.location && (
              <a
                href={
                  typeof post.location.lat === 'number' && typeof post.location.lng === 'number'
                    ? `https://maps.google.com/?q=${post.location.lat},${post.location.lng}`
                    : `https://maps.google.com/?q=${encodeURIComponent(post.location.label)}`
                }
                target="_blank"
                rel="noreferrer"
                className="badge"
                style={{
                  alignSelf: 'flex-start',
                  background: 'rgba(16,185,129,0.14)',
                  color: '#34d399',
                  textDecoration: 'none',
                  fontSize: 12,
                  padding: '4px 10px',
                }}
              >
                <MapPin size={13} /> {post.location.label}
              </a>
            )}

            {post.poll && (
              <div style={{ background: 'var(--bg-input)', border: '1px solid var(--border)', borderRadius: 10, padding: 12, display: 'flex', flexDirection: 'column', gap: 7 }}>
                <div style={{ fontWeight: 700, fontSize: 13.5, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <BarChart3 size={14} color="#a855f7" /> {post.poll.question}
                </div>
                {(() => {
                  const totalVotes = post.poll.options.reduce((sum, o) => sum + o.votes.length, 0);
                  return post.poll.options.map((opt, idx) => {
                    const voted = opt.votes.includes(username);
                    const pct = totalVotes > 0 ? Math.round((opt.votes.length / totalVotes) * 100) : 0;
                    return (
                      <button
                        key={idx}
                        className={`btn ${voted ? '' : 'btn-secondary'}`}
                        style={{ justifyContent: 'space-between', padding: '7px 11px', fontSize: 12.5, position: 'relative', overflow: 'hidden' }}
                        onClick={() => voteOnPost(post.id, idx)}
                      >
                        <span>{opt.label}</span>
                        <span>{opt.votes.length} phiếu ({pct}%)</span>
                      </button>
                    );
                  });
                })()}
              </div>
            )}

            {post.imageUrl && (
              <img
                src={post.imageUrl}
                alt="post"
                style={{ maxHeight: 420, objectFit: 'cover', borderRadius: 10, border: '1px solid var(--border)' }}
              />
            )}

            {post.videoUrl && (
              ytId ? (
                <div style={{ aspectRatio: '16 / 9', width: '100%', borderRadius: 10, overflow: 'hidden' }}>
                  <iframe
                    width="100%"
                    height="100%"
                    src={`https://www.youtube.com/embed/${ytId}?rel=0&playsinline=1`}
                    title="Post Video"
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                    style={{ border: 'none' }}
                  />
                </div>
              ) : (
                <video src={post.videoUrl} controls playsInline style={{ width: '100%', maxHeight: 380, borderRadius: 10 }} />
              )
            )}

            {post.audioUrl && (
              <audio controls src={post.audioUrl} style={{ width: '100%', height: 38 }} />
            )}

            <div style={{ display: 'flex', gap: 2, borderTop: '1px solid var(--border)', paddingTop: 6, flexWrap: 'wrap', alignItems: 'center' }}>
              {REACTIONS.map(({ key, label, Icon }) => {
                const active = myReaction === key;
                const count = post.reactions
                  ? Object.values(post.reactions).filter((r) => normalizeReaction(r) === key).length
                  : key === 'like'
                  ? post.likes
                  : 0;
                return (
                  <button
                    key={key}
                    className={`ghost-btn ${active ? 'active' : ''}`}
                    onClick={() => reactToPost(post.id, key)}
                  >
                    <Icon size={14} /> {label}{count > 0 ? ` (${count})` : ''}
                  </button>
                );
              })}
              <span style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <MessageSquare size={13} /> {post.comments.length}
              </span>
              <button
                className={`ghost-btn ${bookmarks.includes(post.id) ? 'active' : ''}`}
                onClick={() => toggleBookmark(post.id)}
              >
                <Bookmark size={14} /> {bookmarks.includes(post.id) ? 'Đã lưu' : 'Lưu'}
              </button>
              <button
                className={`ghost-btn ${savedCollectionIds[post.id] ? 'active' : ''}`}
                disabled={savingCollectionId === post.id}
                onClick={() => void savePostToCollection(post)}
                title="Lưu bài viết vào Bộ sưu tập (Yêu thích)"
              >
                {savedCollectionIds[post.id] ? (
                  <FolderCheck size={14} color="#4ade80" />
                ) : (
                  <FolderPlus size={14} color="#38bdf8" />
                )}
                {savedCollectionIds[post.id] ? 'Đã lưu BST' : 'Lưu Bộ sưu tập'}
              </button>
              <button
                className="ghost-btn"
                disabled={Boolean(postSummaryLoading[post.id])}
                onClick={() => void summarizePost(post.id)}
                title="Tóm tắt bài viết bằng AI"
              >
                <Sparkles size={14} color="var(--accent)" /> {postSummaryLoading[post.id] ? 'Đang tóm tắt...' : 'Tóm tắt'}
              </button>
              <button
                className="ghost-btn"
                onClick={() => {
                  navigator.vibrate?.(10);
                  const url = getPostShareUrl(post.id);
                  const excerpt = post.content ? post.content.slice(0, 120) : '';
                  void shareOrCopy({
                    title: `${post.author} — Post Chat Click`,
                    text: excerpt || `${post.author} trên Post Chat Click`,
                    url,
                  }).then((res) => {
                    if (res.ok) {
                      setShareMsg(res.method === 'clipboard' ? 'Đã sao chép liên kết bài viết!' : 'Đã chia sẻ bài viết!');
                      setTimeout(() => setShareMsg(''), 2500);
                    }
                  });
                }}
              >
                <Share2 size={14} /> Chia sẻ
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {post.comments.map((c) => (
                <div key={c.id} style={{ background: 'var(--bg-input)', padding: '7px 11px', borderRadius: 8, fontSize: 13 }}>
                  <strong>{c.author}: </strong>
                  {c.text}
                </div>
              ))}
              <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
                <input
                  className="input"
                  placeholder="Viết bình luận..."
                  value={commentInputs[post.id] || ''}
                  onChange={(e) => setCommentInputs((prev) => ({ ...prev, [post.id]: e.target.value }))}
                  onKeyDown={(e) => e.key === 'Enter' && addComment(post.id)}
                />
                <button className="btn btn-secondary" onClick={() => addComment(post.id)}>Gửi</button>
              </div>
            </div>
          </div>
        );
      })}
        </>
      )}
      {showMemories && (
        <MemoriesModal serverUrl={apiSettings.serverUrl} username={username} onClose={() => setShowMemories(false)} />
      )}
    </div>
  );
}
