import { useEffect, useRef, useState } from 'react';
import {
  Film,
  Flame,
  Heart,
  ImagePlus,
  Link2,
  MessageSquare,
  Newspaper,
  PenSquare,
  Search,
  Send,
  Share2,
  Smile,
  Star,
  ThumbsUp,
  Trash2,
  User,
  UserCheck,
  UserPlus,
  Users,
  X,
  Youtube,
} from 'lucide-react';
import type { Socket } from 'socket.io-client';
import type { LinkedAccounts, Post } from '../types';
import type { ApiSettings } from './ApiHubModal';
import { AvatarView } from './AvatarView';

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
  const [feedFilter, setFeedFilter] = useState<'all' | 'others' | 'following' | 'mine'>('all');
  const [selectedAuthor, setSelectedAuthor] = useState<string | null>(null);

  const [showComposer, setShowComposer] = useState(true);
  const [content, setContent] = useState('');
  const [imageData, setImageData] = useState('');
  const [videoData, setVideoData] = useState('');
  const [showVideoLink, setShowVideoLink] = useState(false);

  const [commentInputs, setCommentInputs] = useState<Record<string, string>>({});
  const [shareMsg, setShareMsg] = useState('');
  const [following, setFollowing] = useState<string[]>([]);
  const [followersCount, setFollowersCount] = useState<Record<string, number>>({});

  const imageInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);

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
    fetch(`${apiSettings.serverUrl}/api/posts`)
      .then((r) => r.json())
      .then((data) => Array.isArray(data) && setPosts(data))
      .catch(() => {});

    loadFollows();

    const onNewPost = (post: Post) => setPosts((prev) => [post, ...prev.filter((p) => p.id !== post.id)]);
    const onUpdated = (post: Post) => setPosts((prev) => prev.map((p) => (p.id === post.id ? post : p)));
    const onDeleted = (id: string) => setPosts((prev) => prev.filter((p) => p.id !== id));

    socket.on('new-post', onNewPost);
    socket.on('post-updated', onUpdated);
    socket.on('post-deleted', onDeleted);
    socket.on('follows-updated', loadFollows);
    return () => {
      socket.off('new-post', onNewPost);
      socket.off('post-updated', onUpdated);
      socket.off('post-deleted', onDeleted);
      socket.off('follows-updated', loadFollows);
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
    if (!content.trim() && !imageData && !videoData.trim()) return;
    const badges: string[] = [];
    if (linkedAccounts?.google) badges.push('🌐 Google');
    if (linkedAccounts?.youtube) badges.push('📺 YouTube');
    if (linkedAccounts?.gameId) badges.push(`🎮 ${linkedAccounts.gameId}`);

    await fetch(`${apiSettings.serverUrl}/api/posts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        author: username,
        avatar,
        content,
        imageUrl: imageData,
        videoUrl: videoData,
        badges,
      }),
    });
    navigator.vibrate?.(15);
    setContent('');
    setImageData('');
    setVideoData('');
    setShowVideoLink(false);
  };

  const deletePost = async (postId: string) => {
    await fetch(`${apiSettings.serverUrl}/api/posts/${postId}`, { method: 'DELETE' });
  };

  const reactToPost = async (postId: string, reaction: string) => {
    navigator.vibrate?.(10);
    await fetch(`${apiSettings.serverUrl}/api/posts/${postId}/like`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, reaction }),
    });
  };

  const toggleFollow = async (targetAuthor: string) => {
    await fetch(`${apiSettings.serverUrl}/api/follows/toggle`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ follower: username, target: targetAuthor }),
    });
    loadFollows();
  };

  const addComment = async (postId: string) => {
    const text = commentInputs[postId];
    if (!text?.trim()) return;
    await fetch(`${apiSettings.serverUrl}/api/posts/${postId}/comment`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ author: username, text }),
    });
    setCommentInputs((prev) => ({ ...prev, [postId]: '' }));
  };

  const filteredPosts = posts.filter((p) => {
    if (selectedAuthor && p.author !== selectedAuthor) return false;
    const matchesSearch =
      !search.trim() ||
      p.content.toLowerCase().includes(search.toLowerCase()) ||
      p.author.toLowerCase().includes(search.toLowerCase());
    if (!matchesSearch) return false;
    if (feedFilter === 'others') return p.author !== username;
    if (feedFilter === 'following') return following.includes(p.author);
    if (feedFilter === 'mine') return p.author === username;
    return true;
  });

  return (
    <div style={{ maxWidth: 740, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 16 }}>
      {shareMsg && <div className="badge badge-green">{shareMsg}</div>}

      {/* Top Mode Switch: Tạo bài đăng / Xem bài người khác */}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button className={`btn ${showComposer ? '' : 'btn-secondary'}`} onClick={() => setShowComposer(!showComposer)}>
          <PenSquare size={15} /> Tạo bài đăng (Ảnh · Văn bản · Video)
        </button>
        <button
          className={`btn ${feedFilter === 'others' ? '' : 'btn-secondary'}`}
          onClick={() => {
            setSelectedAuthor(null);
            setFeedFilter('others');
          }}
        >
          <Users size={15} /> Xem bài của người khác ({posts.filter((p) => p.author !== username).length})
        </button>
      </div>

      {/* Composer UI */}
      {showComposer && (
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ fontWeight: 700, fontSize: 15, display: 'flex', alignItems: 'center', gap: 8 }}>
            <PenSquare size={16} color="#a5b4fc" /> Tạo bài đăng mới
          </div>
          <textarea
            className="textarea"
            rows={3}
            placeholder={`${username} ơi, nhập văn bản hoặc đính kèm ảnh, video từ thiết bị...`}
            value={content}
            onChange={(e) => setContent(e.target.value)}
          />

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

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button className="btn btn-secondary" onClick={() => imageInputRef.current?.click()}>
                <ImagePlus size={15} /> Ảnh từ ĐT/Máy
              </button>
              <button className="btn btn-secondary" onClick={() => videoInputRef.current?.click()}>
                <Film size={15} /> Video từ ĐT/Máy
              </button>
              <button className="btn btn-secondary" onClick={() => setShowVideoLink(!showVideoLink)}>
                <Link2 size={15} /> Link Video
              </button>
            </div>

            <input ref={imageInputRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={handleImagePick} />
            <input ref={videoInputRef} type="file" accept="video/*" style={{ display: 'none' }} onChange={handleVideoPick} />

            <button className="btn" onClick={createPost}>
              <Send size={14} /> Đăng bài
            </button>
          </div>
        </div>
      )}

      {/* Viewing specific author banner */}
      {selectedAuthor && (
        <div className="card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderColor: 'var(--accent)' }}>
          <div>
            <strong style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <User size={15} /> Đang xem tất cả bài đăng của: {selectedAuthor}
            </strong>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              {followersCount[selectedAuthor] || 0} người theo dõi
            </div>
          </div>
          <button className="btn btn-secondary" onClick={() => setSelectedAuthor(null)}>
            <X size={14} /> Quay lại tất cả
          </button>
        </div>
      )}

      {/* Filter & Search */}
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <button className={`btn ${feedFilter === 'all' ? '' : 'btn-secondary'}`} onClick={() => { setSelectedAuthor(null); setFeedFilter('all'); }}>
          <Newspaper size={14} /> Tất cả
        </button>
        <button className={`btn ${feedFilter === 'others' ? '' : 'btn-secondary'}`} onClick={() => { setSelectedAuthor(null); setFeedFilter('others'); }}>
          <Users size={14} /> Người khác
        </button>
        <button className={`btn ${feedFilter === 'following' ? '' : 'btn-secondary'}`} onClick={() => { setSelectedAuthor(null); setFeedFilter('following'); }}>
          <Star size={14} /> Đang theo dõi ({following.length})
        </button>
        <button className={`btn ${feedFilter === 'mine' ? '' : 'btn-secondary'}`} onClick={() => { setSelectedAuthor(null); setFeedFilter('mine'); }}>
          <User size={14} /> Của tôi
        </button>
        <div style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 6, minWidth: 180 }}>
          <Search size={16} color="var(--text-secondary)" />
          <input
            className="input"
            placeholder="Tìm bài viết hoặc tác giả..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      {filteredPosts.length === 0 && (
        <div className="card" style={{ textAlign: 'center', color: 'var(--text-secondary)' }}>
          Chưa có bài đăng nào trong mục này.
        </div>
      )}

      {filteredPosts.map((post) => {
        const myReaction = post.reactions?.[username] || (post.likedBy.includes(username) ? '👍' : '');
        const isFollowing = following.includes(post.author);
        const followerTotal = followersCount[post.author] || 0;
        const ytId = post.videoUrl ? extractYouTubeId(post.videoUrl) : null;

        return (
          <div key={post.id} className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
              <div
                style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer' }}
                onClick={() => setSelectedAuthor(post.author)}
                title="Bấm để xem tất cả bài của tác giả này"
              >
                <AvatarView avatar={post.avatar} name={post.author} size={38} />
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
                  <button
                    className={`btn ${isFollowing ? 'btn-success' : 'btn-secondary'}`}
                    style={{ padding: '5px 10px', fontSize: 12 }}
                    onClick={() => toggleFollow(post.author)}
                  >
                    {isFollowing ? <UserCheck size={13} /> : <UserPlus size={13} />}
                    {isFollowing ? 'Đang theo dõi' : 'Follow'}
                  </button>
                )}
                {post.author === username && (
                  <button className="btn btn-secondary" style={{ padding: '5px 8px' }} onClick={() => deletePost(post.id)} title="Xóa bài">
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
            </div>

            {post.content && <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.5 }}>{post.content}</div>}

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

            <div style={{ display: 'flex', gap: 6, borderTop: '1px solid var(--border)', paddingTop: 10, flexWrap: 'wrap', alignItems: 'center' }}>
              {REACTIONS.map(({ key, label, Icon }) => {
                const active = myReaction === key || (key === 'like' && myReaction === '👍');
                const count = post.reactions
                  ? Object.values(post.reactions).filter((r) => r === key || (key === 'like' && r === '👍')).length
                  : key === 'like'
                  ? post.likes
                  : 0;
                return (
                  <button
                    key={key}
                    className={`btn ${active ? '' : 'btn-secondary'}`}
                    style={{ padding: '5px 10px', fontSize: 12.5 }}
                    onClick={() => reactToPost(post.id, key)}
                  >
                    <Icon size={13} /> {label} {count > 0 ? count : ''}
                  </button>
                );
              })}
              <span className="badge" style={{ marginLeft: 'auto' }}>
                <MessageSquare size={13} /> {post.comments.length} Bình luận
              </span>
              <button
                className="btn btn-secondary"
                style={{ padding: '5px 9px', fontSize: 12 }}
                onClick={() => {
                  navigator.vibrate?.(10);
                  if (navigator.share) {
                    navigator.share({ title: `${post.author} — Post Chat Click`, text: post.content }).catch(() => {});
                  } else {
                    navigator.clipboard?.writeText(`${post.author}: ${post.content}`);
                    setShareMsg('📋 Đã copy nội dung bài viết!');
                    setTimeout(() => setShareMsg(''), 2500);
                  }
                }}
              >
                <Share2 size={13} /> Chia sẻ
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
    </div>
  );
}
