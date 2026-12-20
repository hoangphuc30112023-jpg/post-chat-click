import { useEffect, useRef, useState } from 'react';
import { ImagePlus, MessageSquare, Search, Send, Share2, Trash2, UserCheck, UserPlus, X } from 'lucide-react';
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

const REACTIONS = ['👍', '❤️', '😂', '🔥'];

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

export function FeedTab({ socket, apiSettings, username, avatar, linkedAccounts }: Props) {
  const [posts, setPosts] = useState<Post[]>([]);
  const [search, setSearch] = useState('');
  const [feedFilter, setFeedFilter] = useState<'all' | 'following'>('all');
  const [content, setContent] = useState('');
  const [imageData, setImageData] = useState('');
  const [commentInputs, setCommentInputs] = useState<Record<string, string>>({});
  const [shareMsg, setShareMsg] = useState('');
  const [following, setFollowing] = useState<string[]>([]);
  const [followersCount, setFollowersCount] = useState<Record<string, number>>({});
  const fileInputRef = useRef<HTMLInputElement>(null);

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
      const dataUrl = await resizePostImage(file);
      setImageData(dataUrl);
    } catch {
      setShareMsg('⚠️ Không đọc được file ảnh.');
    }
  };

  const createPost = async () => {
    if (!content.trim() && !imageData) return;
    const badges: string[] = [];
    if (linkedAccounts?.google) badges.push('🌐 Google');
    if (linkedAccounts?.youtube) badges.push('📺 YouTube');
    if (linkedAccounts?.gameId) badges.push(`🎮 ${linkedAccounts.gameId}`);

    await fetch(`${apiSettings.serverUrl}/api/posts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ author: username, avatar, content, imageUrl: imageData, badges }),
    });
    setContent('');
    setImageData('');
  };

  const deletePost = async (postId: string) => {
    await fetch(`${apiSettings.serverUrl}/api/posts/${postId}`, { method: 'DELETE' });
  };

  const reactToPost = async (postId: string, reaction: string) => {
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

  const pushToDiscord = async (post: Post) => {
    const res = await fetch(`${apiSettings.serverUrl}/api/integrations/discord`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ webhookUrl: apiSettings.discordWebhook, content: `**${post.author}**: ${post.content}` }),
    });
    const data = await res.json();
    setShareMsg(data.ok ? '✅ Đã đẩy bài lên Discord!' : `⚠️ ${data.error}`);
    setTimeout(() => setShareMsg(''), 3000);
  };

  const filteredPosts = posts.filter((p) => {
    const matchesSearch =
      !search.trim() ||
      p.content.toLowerCase().includes(search.toLowerCase()) ||
      p.author.toLowerCase().includes(search.toLowerCase());
    const matchesFollow = feedFilter === 'all' || following.includes(p.author) || p.author === username;
    return matchesSearch && matchesFollow;
  });

  return (
    <div style={{ maxWidth: 740, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 16 }}>
      {shareMsg && <div className="badge badge-green">{shareMsg}</div>}

      {/* Composer */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ fontWeight: 700, fontSize: 15 }}>✍️ Đăng bài viết mới</div>
        <textarea
          className="textarea"
          rows={3}
          placeholder={`${username} ơi, chia sẻ cảm nghĩ hoặc ảnh từ thiết bị...`}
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

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn btn-secondary" onClick={() => fileInputRef.current?.click()}>
            <ImagePlus size={15} /> Lấy ảnh từ thiết bị
          </button>
          <input ref={fileInputRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={handleImagePick} />

          <button className="btn" onClick={createPost}>
            <Send size={14} /> Đăng bài
          </button>
        </div>
      </div>

      {/* Filter & Search */}
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <button className={`btn ${feedFilter === 'all' ? '' : 'btn-secondary'}`} onClick={() => setFeedFilter('all')}>
          Tất cả bài viết
        </button>
        <button className={`btn ${feedFilter === 'following' ? '' : 'btn-secondary'}`} onClick={() => setFeedFilter('following')}>
          Đang theo dõi ({following.length})
        </button>
        <div style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 6, minWidth: 200 }}>
          <Search size={16} color="var(--text-secondary)" />
          <input
            className="input"
            placeholder="Tìm kiếm bài viết hoặc tác giả..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      {filteredPosts.map((post) => {
        const myReaction = post.reactions?.[username] || (post.likedBy.includes(username) ? '👍' : '');
        const isFollowing = following.includes(post.author);
        const followerTotal = followersCount[post.author] || 0;

        return (
          <div key={post.id} className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <AvatarView avatar={post.avatar} size={38} />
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

            {/* Thả thích / Reactions */}
            <div style={{ display: 'flex', gap: 6, borderTop: '1px solid var(--border)', paddingTop: 10, flexWrap: 'wrap', alignItems: 'center' }}>
              {REACTIONS.map((emoji) => {
                const active = myReaction === emoji;
                const count = post.reactions
                  ? Object.values(post.reactions).filter((r) => r === emoji).length
                  : emoji === '👍'
                  ? post.likes
                  : 0;
                return (
                  <button
                    key={emoji}
                    className={`btn ${active ? '' : 'btn-secondary'}`}
                    style={{ padding: '5px 10px', fontSize: 13 }}
                    onClick={() => reactToPost(post.id, emoji)}
                  >
                    {emoji} {count > 0 ? count : ''}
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
              {apiSettings.discordWebhook && (
                <button className="btn btn-secondary" onClick={() => pushToDiscord(post)}>
                  <Share2 size={13} /> Discord
                </button>
              )}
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
