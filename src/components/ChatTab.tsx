import { useEffect, useRef, useState } from 'react';
import { Check, Hash, MessageSquareLock, Plus, Send, UserPlus, Users, X } from 'lucide-react';
import type { Socket } from 'socket.io-client';
import type { ChatMessage, OnlineUser } from '../types';
import { AvatarView } from './AvatarView';

interface Props {
  socket: Socket;
  serverUrl: string;
  username: string;
  onlineUsers: OnlineUser[];
}

interface FriendReq {
  id: string;
  from: string;
  to: string;
}

interface ChatGroup {
  id: string;
  name: string;
  members: string[];
}

const QUICK_EMOJIS = ['👍', '😂', '🔥', '🎮', '❤️', '👀'];

export function ChatTab({ socket, serverUrl, username, onlineUsers }: Props) {
  const [rooms, setRooms] = useState<string[]>(['chung', 'game', 'youtube']);
  const [groups, setGroups] = useState<ChatGroup[]>([]);
  const [friends, setFriends] = useState<string[]>([]);
  const [incomingReqs, setIncomingReqs] = useState<FriendReq[]>([]);
  const [friendInput, setFriendInput] = useState('');
  const [friendMsg, setFriendMsg] = useState('');

  const [showGroupCreator, setShowGroupCreator] = useState(false);
  const [groupName, setGroupName] = useState('');
  const [selectedMembers, setSelectedMembers] = useState<string[]>([]);

  const [activeRoom, setActiveRoom] = useState('chung');
  const [activeTitle, setActiveTitle] = useState('# chung');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [typingUser, setTypingUser] = useState('');
  const bottomRef = useRef<HTMLDivElement>(null);
  const typingTimeoutRef = useRef<number | null>(null);

  const loadSocialData = () => {
    fetch(`${serverUrl}/api/rooms`)
      .then((r) => r.json())
      .then((list) => Array.isArray(list) && setRooms(list))
      .catch(() => {});

    fetch(`${serverUrl}/api/groups?username=${encodeURIComponent(username)}`)
      .then((r) => r.json())
      .then((list) => Array.isArray(list) && setGroups(list))
      .catch(() => {});

    fetch(`${serverUrl}/api/friends?username=${encodeURIComponent(username)}`)
      .then((r) => r.json())
      .then((data) => {
        setFriends(data.friends || []);
        setIncomingReqs(data.incoming || []);
      })
      .catch(() => {});
  };

  useEffect(() => {
    loadSocialData();
    socket.on('rooms-updated', loadSocialData);
    socket.on('groups-updated', loadSocialData);
    socket.on('friends-updated', loadSocialData);
    return () => {
      socket.off('rooms-updated', loadSocialData);
      socket.off('groups-updated', loadSocialData);
      socket.off('friends-updated', loadSocialData);
    };
  }, [socket, serverUrl, username]);

  useEffect(() => {
    socket.emit('join-room', { room: activeRoom });

    const onHistory = ({ room, messages: hist }: { room: string; messages: ChatMessage[] }) => {
      if (room === activeRoom) setMessages(hist);
    };
    const onNewMsg = (msg: ChatMessage) => {
      if (msg.room === activeRoom) {
        setMessages((prev) => [...prev, msg]);
        setTypingUser('');
      }
    };
    const onTyping = ({ room, username: who }: { room: string; username: string }) => {
      if (room === activeRoom && who !== username) {
        setTypingUser(who);
        if (typingTimeoutRef.current) window.clearTimeout(typingTimeoutRef.current);
        typingTimeoutRef.current = window.setTimeout(() => setTypingUser(''), 2000);
      }
    };

    socket.on('room-history', onHistory);
    socket.on('new-message', onNewMsg);
    socket.on('chat-typing', onTyping);
    return () => {
      socket.off('room-history', onHistory);
      socket.off('new-message', onNewMsg);
      socket.off('chat-typing', onTyping);
    };
  }, [socket, activeRoom, username]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const sendMessage = () => {
    if (!input.trim()) return;
    socket.emit('send-message', { room: activeRoom, sender: username, text: input });
    setInput('');
  };

  const sendFriendRequest = async (targetName?: string) => {
    const to = (targetName ?? friendInput).trim();
    if (!to) return;
    const res = await fetch(`${serverUrl}/api/friends/request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: username, to }),
    });
    const data = await res.json();
    setFriendMsg(res.ok ? `Đã gửi lời mời kết bạn tới ${to}!` : data.error);
    if (!targetName) setFriendInput('');
    setTimeout(() => setFriendMsg(''), 3000);
  };

  const respondFriend = async (requestId: string, accept: boolean) => {
    await fetch(`${serverUrl}/api/friends/respond`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ requestId, accept }),
    });
    loadSocialData();
  };

  const createGroup = async () => {
    if (!groupName.trim()) return;
    const res = await fetch(`${serverUrl}/api/groups`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: groupName, members: selectedMembers, createdBy: username }),
    });
    if (res.ok) {
      const grp: ChatGroup = await res.json();
      setGroupName('');
      setSelectedMembers([]);
      setShowGroupCreator(false);
      setActiveRoom(grp.id);
      setActiveTitle(`👥 ${grp.name}`);
      loadSocialData();
    }
  };

  const openDm = (other: string) => {
    const dmId = 'dm:' + [username, other].sort().join(':');
    setActiveRoom(dmId);
    setActiveTitle(`🔒 Chat riêng: ${other}`);
  };

  return (
    <div className="chat-layout">
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 14, overflowY: 'auto' }}>
        {/* Kết bạn */}
        <div>
          <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 6 }}>
            KẾT BẠN & LỜI MỜI
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            <input
              className="input"
              style={{ padding: '6px 8px', fontSize: 12 }}
              placeholder="Tên bạn bè..."
              value={friendInput}
              onChange={(e) => setFriendInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && sendFriendRequest()}
            />
            <button className="btn" style={{ padding: '6px 9px' }} onClick={() => sendFriendRequest()} title="Gửi lời mời kết bạn">
              <UserPlus size={14} />
            </button>
          </div>
          {friendMsg && <div style={{ fontSize: 11, color: '#6ee7b7', marginTop: 4 }}>{friendMsg}</div>}
          {incomingReqs.map((r) => (
            <div key={r.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 6, background: 'var(--bg-input)', padding: '6px 8px', borderRadius: 8, fontSize: 12 }}>
              <span>{r.from}</span>
              <div style={{ display: 'flex', gap: 4 }}>
                <button className="btn btn-success" style={{ padding: '3px 6px' }} onClick={() => respondFriend(r.id, true)}><Check size={12} /></button>
                <button className="btn btn-danger" style={{ padding: '3px 6px' }} onClick={() => respondFriend(r.id, false)}><X size={12} /></button>
              </div>
            </div>
          ))}
        </div>

        {/* Nhóm chat */}
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
            <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)' }}>NHÓM CHAT ({groups.length})</span>
            <button className="btn btn-secondary" style={{ padding: '3px 7px', fontSize: 11 }} onClick={() => setShowGroupCreator(!showGroupCreator)}>
              <Plus size={12} /> Tạo nhóm
            </button>
          </div>
          {showGroupCreator && (
            <div style={{ background: 'var(--bg-input)', padding: 8, borderRadius: 10, border: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 8 }}>
              <input className="input" style={{ padding: '6px 8px', fontSize: 12 }} placeholder="Tên nhóm chat..." value={groupName} onChange={(e) => setGroupName(e.target.value)} />
              <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>Mời thành viên:</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                {Array.from(new Set([...friends, ...onlineUsers.map((u) => u.username)])).filter((n) => n !== username).map((name) => {
                  const picked = selectedMembers.includes(name);
                  return (
                    <button
                      key={name}
                      className={`btn ${picked ? '' : 'btn-secondary'}`}
                      style={{ padding: '3px 7px', fontSize: 11 }}
                      onClick={() => setSelectedMembers((prev) => (picked ? prev.filter((x) => x !== name) : [...prev, name]))}
                    >
                      {name}
                    </button>
                  );
                })}
              </div>
              <button className="btn btn-success" style={{ padding: '5px 8px', fontSize: 12 }} onClick={createGroup}>Tạo nhóm ngay</button>
            </div>
          )}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {groups.map((g) => (
              <button
                key={g.id}
                className={`nav-btn ${activeRoom === g.id ? 'active' : ''}`}
                onClick={() => {
                  setActiveRoom(g.id);
                  setActiveTitle(`👥 ${g.name} (${g.members.length})`);
                }}
              >
                <Users size={15} /> {g.name}
              </button>
            ))}
          </div>
        </div>

        {/* Chat riêng với bạn bè */}
        <div>
          <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 6 }}>
            CHAT RIÊNG · BẠN BÈ ({friends.length})
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {friends.map((f) => (
              <button key={f} className={`nav-btn ${activeRoom === 'dm:' + [username, f].sort().join(':') ? 'active' : ''}`} onClick={() => openDm(f)}>
                <MessageSquareLock size={14} /> {f}
              </button>
            ))}
          </div>
        </div>

        {/* Kênh chung */}
        <div>
          <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 6 }}>KÊNH CHUNG</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {rooms.map((r) => (
              <button
                key={r}
                className={`nav-btn ${activeRoom === r ? 'active' : ''}`}
                onClick={() => {
                  setActiveRoom(r);
                  setActiveTitle(`# ${r}`);
                }}
              >
                <Hash size={15} /> {r}
              </button>
            ))}
          </div>
        </div>

        {/* Online users */}
        <div>
          <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 6 }}>
            ĐANG ONLINE ({onlineUsers.length})
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {onlineUsers.filter((u) => u.username !== username).map((u) => (
              <div key={u.socketId} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                <button className="nav-btn" style={{ flex: 1, padding: '6px 8px' }} onClick={() => openDm(u.username)}>
                  <AvatarView avatar={u.avatar} size={20} />
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{u.username}</span>
                </button>
                {!friends.includes(u.username) && (
                  <button className="btn btn-secondary" style={{ padding: '5px 7px' }} onClick={() => sendFriendRequest(u.username)} title="Kết bạn">
                    <UserPlus size={12} />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Chat Pane */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10, minHeight: 0 }}>
        <div style={{ borderBottom: '1px solid var(--border)', paddingBottom: 10, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontWeight: 700 }}>{activeTitle}</span>
          {typingUser && <span style={{ fontSize: 12, color: '#a5b4fc' }}>{typingUser} đang nhập...</span>}
        </div>

        <div className="chat-messages">
          {messages.length === 0 && (
            <div style={{ color: 'var(--text-secondary)', fontSize: 13 }}>
              Chưa có tin nhắn nào. Hãy gửi lời chào đầu tiên!
            </div>
          )}
          {messages.map((m) => {
            const isMe = m.sender === username;
            return (
              <div key={m.id} className={`msg-bubble ${isMe ? 'me' : ''}`}>
                <div style={{ fontSize: 11, opacity: 0.75, marginBottom: 3 }}>
                  {m.sender} · {new Date(m.createdAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}
                </div>
                <div>{m.text}</div>
              </div>
            );
          })}
          <div ref={bottomRef} />
        </div>

        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {QUICK_EMOJIS.map((em) => (
            <button key={em} className="btn btn-secondary" style={{ padding: '4px 8px', fontSize: 13 }} onClick={() => setInput((prev) => prev + em)}>
              {em}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', gap: 8 }}>
          <input
            className="input"
            placeholder="Nhập tin nhắn..."
            value={input}
            onChange={(e) => {
              setInput(e.target.value);
              socket.emit('chat-typing', { room: activeRoom, username });
            }}
            onKeyDown={(e) => e.key === 'Enter' && sendMessage()}
          />
          <button className="btn" onClick={sendMessage}>
            <Send size={15} /> Gửi
          </button>
        </div>
      </div>
    </div>
  );
}
