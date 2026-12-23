import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Award,
  CheckCircle2,
  Clock,
  Coins,
  Gavel,
  Gift,
  History,
  Lock,
  LogIn,
  Package,
  RefreshCw,
  Send,
  ShoppingBag,
  Sparkles,
  Tag,
} from 'lucide-react';
import type {
  CollectibleCatalogItem,
  InventoryItem,
  MarketAuction,
  MarketHistoryEntry,
  MarketListing,
  MarketState,
} from '../types';
import { getAuthHeaders } from '../utils/notifications';

export interface MarketplacePanelProps {
  username: string;
  isRegistered: boolean;
  serverUrl: string;
  userPoints: number;
  socket: any;
  onPointsUpdated?: (pts: number) => void;
  onCosmeticsUpdated?: (cosmetics: any) => void;
  onRequireLogin?: () => void;
}

type MarketSubTab = 'listings' | 'auctions' | 'inventory' | 'history';
type ItemActionMode = 'sell' | 'auction' | 'gift';

const RARITY_STYLES: Record<string, { label: string; color: string; bg: string; border: string }> = {
  common: {
    label: 'Phổ thông',
    color: '#cbd5e1',
    bg: 'rgba(148, 163, 184, 0.16)',
    border: 'rgba(148, 163, 184, 0.35)',
  },
  rare: {
    label: 'Hiếm',
    color: '#60a5fa',
    bg: 'rgba(59, 130, 246, 0.16)',
    border: 'rgba(59, 130, 246, 0.4)',
  },
  epic: {
    label: 'Sử thi',
    color: '#c084fc',
    bg: 'rgba(168, 85, 247, 0.18)',
    border: 'rgba(168, 85, 247, 0.45)',
  },
  legendary: {
    label: 'Huyền thoại',
    color: '#facc15',
    bg: 'rgba(234, 179, 8, 0.18)',
    border: 'rgba(234, 179, 8, 0.5)',
  },
};

function getRarityMeta(rarity?: string) {
  const key = String(rarity || 'common').toLowerCase();
  return RARITY_STYLES[key] || RARITY_STYLES.common;
}

function getTypeLabel(type?: string) {
  if (type === 'frame') return 'Khung Avatar';
  if (type === 'badge') return 'Huy hiệu';
  return 'Vật phẩm';
}

function getSourceLabel(source?: string) {
  switch (source) {
    case 'shop':
      return 'Xu Shop';
    case 'battlepass':
      return 'Battle Pass';
    case 'gift':
      return 'Quà tặng P2P';
    case 'market':
    case 'sale':
      return 'Chợ P2P';
    case 'auction':
      return 'Đấu giá Xu';
    case 'backfill':
      return 'Kho cũ';
    default:
      return source || 'Hệ thống';
  }
}

function formatCountdown(endsAt: number, nowMs: number): { text: string; expired: boolean } {
  const diff = endsAt - nowMs;
  if (!Number.isFinite(diff) || diff <= 0) {
    return { text: 'Đã hết giờ', expired: true };
  }
  const totalSec = Math.floor(diff / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (days > 0) {
    return { text: `${days}n ${pad(hours)}:${pad(mins)}:${pad(secs)}`, expired: false };
  }
  return { text: `${pad(hours)}:${pad(mins)}:${pad(secs)}`, expired: false };
}

function formatTimestamp(ts?: number | string | null): string {
  if (!ts) return '';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
  });
}

function sameUser(a?: string | null, b?: string | null): boolean {
  return Boolean(a && b && a.trim().toLowerCase() === b.trim().toLowerCase());
}

export function MarketplacePanel({
  username,
  isRegistered,
  serverUrl,
  userPoints,
  socket,
  onPointsUpdated,
  onCosmeticsUpdated,
  onRequireLogin,
}: MarketplacePanelProps) {
  const [subTab, setSubTab] = useState<MarketSubTab>('listings');
  const [marketState, setMarketState] = useState<MarketState | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [busyAction, setBusyAction] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [successMsg, setSuccessMsg] = useState<string>('');
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [rarityFilter, setRarityFilter] = useState<string>('all');

  // Auction bid amounts per auction id
  const [bidInputs, setBidInputs] = useState<Record<string, string>>({});

  // Inventory inline form state
  const [activeItemForm, setActiveItemForm] = useState<{
    instanceId: string;
    mode: ItemActionMode;
  } | null>(null);
  const [sellPriceInput, setSellPriceInput] = useState<string>('50');
  const [auctionStartInput, setAuctionStartInput] = useState<string>('30');
  const [auctionIncrementInput, setAuctionIncrementInput] = useState<string>('5');
  const [auctionDurationInput, setAuctionDurationInput] = useState<string>('60');
  const [giftRecipientInput, setGiftRecipientInput] = useState<string>('');
  const [giftMessageInput, setGiftMessageInput] = useState<string>('');

  const base = useMemo(() => String(serverUrl || '').replace(/\/$/, ''), [serverUrl]);

  const loadMarketState = useCallback(
    async (silent = false) => {
      if (!base) return;
      if (!silent) setLoading(true);
      try {
        const res = await fetch(
          `${base}/api/market/state?username=${encodeURIComponent(username)}`,
          { headers: getAuthHeaders(false) }
        );
        if (!res.ok) {
          if (!silent) {
            const err = await res.json().catch(() => ({}));
            setErrorMsg(err.error || 'Không thể tải dữ liệu Chợ P2P.');
          }
          return;
        }
        const data = (await res.json()) as MarketState;
        setMarketState(data);
        if (typeof data.points === 'number' && data.points !== userPoints) {
          onPointsUpdated?.(data.points);
        }
      } catch {
        if (!silent) {
          setErrorMsg('Lỗi kết nối máy chủ khi tải Chợ P2P.');
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [base, username, userPoints, onPointsUpdated]
  );

  useEffect(() => {
    loadMarketState(false);
  }, [loadMarketState]);

  // Listen for real-time market, points, and cosmetics updates
  useEffect(() => {
    if (!socket || typeof socket.on !== 'function') return;

    const handleMarketUpdated = () => {
      loadMarketState(true);
    };
    const handlePointsUpdated = (payload: { username?: string; points?: number }) => {
      if (payload && sameUser(payload.username, username) && typeof payload.points === 'number') {
        setMarketState((prev) => (prev ? { ...prev, points: payload.points as number } : prev));
        onPointsUpdated?.(payload.points);
      }
    };
    const handleCosmeticsUpdated = (payload: { username?: string; cosmetics?: any }) => {
      if (payload && sameUser(payload.username, username) && payload.cosmetics) {
        onCosmeticsUpdated?.(payload.cosmetics);
      }
      loadMarketState(true);
    };

    socket.on('market:updated', handleMarketUpdated);
    socket.on('points-updated', handlePointsUpdated);
    socket.on('cosmetics-updated', handleCosmeticsUpdated);

    return () => {
      if (typeof socket.off === 'function') {
        socket.off('market:updated', handleMarketUpdated);
        socket.off('points-updated', handlePointsUpdated);
        socket.off('cosmetics-updated', handleCosmeticsUpdated);
      }
    };
  }, [socket, username, loadMarketState, onPointsUpdated, onCosmeticsUpdated]);

  // Live 1s countdown ticker when there are active auctions
  const activeAuctions = useMemo(
    () => (marketState?.auctions || []).filter((a) => a.status === 'active'),
    [marketState?.auctions]
  );

  useEffect(() => {
    if (activeAuctions.length === 0) return;
    setNowMs(Date.now());
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [activeAuctions.length]);

  const catalogById = useMemo(() => {
    const map = new Map<string, CollectibleCatalogItem>();
    for (const item of marketState?.catalog || []) {
      map.set(item.id, item);
    }
    return map;
  }, [marketState?.catalog]);

  const feeRate = typeof marketState?.feeRate === 'number' ? marketState.feeRate : 0.05;
  const feePercentLabel = Math.round(feeRate * 100);
  const displayPoints =
    typeof marketState?.points === 'number' ? marketState.points : userPoints;

  const activeListings = useMemo(() => {
    const all = (marketState?.listings || []).filter((l) => l.status === 'active');
    if (rarityFilter === 'all') return all;
    return all.filter((l) => String(l.rarity || 'common').toLowerCase() === rarityFilter);
  }, [marketState?.listings, rarityFilter]);

  const filteredAuctions = useMemo(() => {
    const all = activeAuctions;
    if (rarityFilter === 'all') return all;
    return all.filter((a) => String(a.rarity || 'common').toLowerCase() === rarityFilter);
  }, [activeAuctions, rarityFilter]);

  const endedAuctions = useMemo(
    () => (marketState?.auctions || []).filter((a) => a.status !== 'active').slice(0, 8),
    [marketState?.auctions]
  );

  const inventoryItems: InventoryItem[] = marketState?.inventory || [];
  const historyEntries: MarketHistoryEntry[] = marketState?.history || [];
  const onlineSuggestions = useMemo(
    () => (marketState?.onlineUsers || []).filter((u) => !sameUser(u, username)),
    [marketState?.onlineUsers, username]
  );

  const clearFeedback = () => {
    setErrorMsg('');
    setSuccessMsg('');
  };

  const applyResponseUpdates = (data: any) => {
    if (typeof data?.points === 'number') {
      onPointsUpdated?.(data.points);
      window.dispatchEvent(
        new CustomEvent('omni-economy-updated', { detail: { points: data.points } })
      );
    }
    if (data?.cosmetics) {
      onCosmeticsUpdated?.(data.cosmetics);
    }
  };

  const ensureRegistered = (): boolean => {
    if (!isRegistered) {
      setErrorMsg('Vui lòng đăng nhập tài khoản để thực hiện giao dịch Chợ P2P, Đấu giá hoặc Tặng quà.');
      onRequireLogin?.();
      return false;
    }
    return true;
  };

  const postJson = async (path: string, body: Record<string, any>, actionKey: string, okMsg: string) => {
    clearFeedback();
    setBusyAction(actionKey);
    try {
      const res = await fetch(`${base}${path}`, {
        method: 'POST',
        headers: getAuthHeaders(true),
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data.error || 'Thao tác thất bại, vui lòng thử lại.');
        if (res.status === 401 && !isRegistered) {
          onRequireLogin?.();
        }
        return null;
      }
      applyResponseUpdates(data);
      setSuccessMsg(okMsg);
      await loadMarketState(true);
      return data;
    } catch {
      setErrorMsg('Lỗi kết nối máy chủ.');
      return null;
    } finally {
      setBusyAction('');
    }
  };

  const handleBuyListing = async (listing: MarketListing) => {
    if (!ensureRegistered()) return;
    await postJson(
      `/api/market/listings/${encodeURIComponent(listing.id)}/buy`,
      { buyer: username },
      `buy:${listing.id}`,
      `Đã mua "${listing.itemName}" với giá ${listing.priceXu} xu!`
    );
  };

  const handleCancelListing = async (listing: MarketListing) => {
    if (!ensureRegistered()) return;
    await postJson(
      `/api/market/listings/${encodeURIComponent(listing.id)}/cancel`,
      { seller: username },
      `cancel-listing:${listing.id}`,
      `Đã hủy niêm yết "${listing.itemName}" và trả vật phẩm về kho.`
    );
  };

  const handlePlaceBid = async (auction: MarketAuction, minNextBid: number) => {
    if (!ensureRegistered()) return;
    const rawVal = bidInputs[auction.id] ?? String(minNextBid);
    const amountXu = Math.floor(Number(rawVal));
    if (!Number.isFinite(amountXu) || amountXu < minNextBid) {
      setErrorMsg(`Giá đặt tối thiểu là ${minNextBid} xu.`);
      return;
    }
    const res = await postJson(
      `/api/market/auctions/${encodeURIComponent(auction.id)}/bid`,
      { bidder: username, amountXu },
      `bid:${auction.id}`,
      `Đã đặt giá ${amountXu} xu cho "${auction.itemName}"!`
    );
    if (res) {
      setBidInputs((prev) => {
        const next = { ...prev };
        delete next[auction.id];
        return next;
      });
    }
  };

  const handleSettleAuction = async (auction: MarketAuction) => {
    if (!ensureRegistered()) return;
    await postJson(
      `/api/market/auctions/${encodeURIComponent(auction.id)}/settle`,
      { actor: username },
      `settle:${auction.id}`,
      `Đã chốt phiên đấu giá "${auction.itemName}".`
    );
  };

  const handleCancelAuction = async (auction: MarketAuction) => {
    if (!ensureRegistered()) return;
    await postJson(
      `/api/market/auctions/${encodeURIComponent(auction.id)}/cancel`,
      { seller: username },
      `cancel-auction:${auction.id}`,
      `Đã hủy phiên đấu giá "${auction.itemName}" và trả vật phẩm về kho.`
    );
  };

  const openItemForm = (item: InventoryItem, mode: ItemActionMode) => {
    clearFeedback();
    if (activeItemForm?.instanceId === item.instanceId && activeItemForm.mode === mode) {
      setActiveItemForm(null);
      return;
    }
    const meta = catalogById.get(item.itemId);
    const basePrice = meta?.price && meta.price > 0 ? meta.price : 50;
    setSellPriceInput(String(basePrice));
    setAuctionStartInput(String(Math.max(10, Math.floor(basePrice * 0.6))));
    setAuctionIncrementInput('5');
    setAuctionDurationInput('60');
    setGiftRecipientInput('');
    setGiftMessageInput('');
    setActiveItemForm({ instanceId: item.instanceId, mode });
  };

  const handleCreateListing = async (item: InventoryItem) => {
    if (!ensureRegistered()) return;
    const priceXu = Math.floor(Number(sellPriceInput));
    if (!Number.isFinite(priceXu) || priceXu < 1 || priceXu > 100000) {
      setErrorMsg('Giá niêm yết phải là số nguyên từ 1 đến 100.000 xu.');
      return;
    }
    const data = await postJson(
      '/api/market/listings',
      { seller: username, instanceId: item.instanceId, priceXu },
      `list:${item.instanceId}`,
      `Đã đăng bán "${item.name}" với giá ${priceXu} xu.`
    );
    if (data) {
      setActiveItemForm(null);
      setSubTab('listings');
    }
  };

  const handleCreateAuction = async (item: InventoryItem) => {
    if (!ensureRegistered()) return;
    const startPriceXu = Math.floor(Number(auctionStartInput));
    const minIncrementXu = Math.floor(Number(auctionIncrementInput));
    const durationMinutes = Math.floor(Number(auctionDurationInput));
    if (!Number.isFinite(startPriceXu) || startPriceXu < 1 || startPriceXu > 100000) {
      setErrorMsg('Giá khởi điểm phải từ 1 đến 100.000 xu.');
      return;
    }
    if (!Number.isFinite(minIncrementXu) || minIncrementXu < 1 || minIncrementXu > 10000) {
      setErrorMsg('Bước giá tối thiểu phải từ 1 đến 10.000 xu.');
      return;
    }
    if (!Number.isFinite(durationMinutes) || durationMinutes < 1 || durationMinutes > 10080) {
      setErrorMsg('Thời lượng đấu giá phải từ 1 phút đến 10.080 phút (7 ngày).');
      return;
    }
    const data = await postJson(
      '/api/market/auctions',
      {
        seller: username,
        instanceId: item.instanceId,
        startPriceXu,
        minIncrementXu,
        durationMinutes,
      },
      `auction:${item.instanceId}`,
      `Đã mở phiên đấu giá "${item.name}" (khởi điểm ${startPriceXu} xu, ${durationMinutes} phút).`
    );
    if (data) {
      setActiveItemForm(null);
      setSubTab('auctions');
    }
  };

  const handleSendGift = async (item: InventoryItem) => {
    if (!ensureRegistered()) return;
    const to = giftRecipientInput.trim();
    if (!to) {
      setErrorMsg('Vui lòng nhập tên người nhận quà.');
      return;
    }
    if (sameUser(to, username)) {
      setErrorMsg('Không thể tự tặng vật phẩm cho chính mình.');
      return;
    }
    const data = await postJson(
      '/api/market/gift',
      {
        from: username,
        to,
        instanceId: item.instanceId,
        message: giftMessageInput.trim().slice(0, 140),
      },
      `gift:${item.instanceId}`,
      `Đã tặng "${item.name}" cho ${to} (0% phí)!`
    );
    if (data) {
      setActiveItemForm(null);
    }
  };

  const renderItemBadgeIcon = (itemId: string, type?: string) => {
    const meta = catalogById.get(itemId);
    const color = meta?.previewColor || (type === 'badge' ? '#f59e0b' : '#6366f1');
    return (
      <div
        style={{
          width: 40,
          height: 40,
          borderRadius: 10,
          background: `${color}26`,
          border: `1.5px solid ${color}`,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color,
          flexShrink: 0,
        }}
      >
        {type === 'badge' ? <Award size={19} /> : <Sparkles size={19} />}
      </div>
    );
  };

  const renderRarityPill = (rarity?: string) => {
    const meta = getRarityMeta(rarity);
    return (
      <span
        className="badge"
        style={{
          background: meta.bg,
          color: meta.color,
          border: `1px solid ${meta.border}`,
          fontSize: 10.5,
          padding: '2px 7px',
        }}
      >
        {meta.label}
      </span>
    );
  };

  return (
    <div
      className="card"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 14,
        width: '100%',
        maxWidth: '100%',
        minWidth: 0,
        boxSizing: 'border-box',
      }}
    >
      {/* Header */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 10,
        }}
      >
        <div style={{ minWidth: 0 }}>
          <div
            style={{
              fontWeight: 700,
              fontSize: 15.5,
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              flexWrap: 'wrap',
            }}
          >
            <ShoppingBag size={18} color="#38bdf8" />
            <span>Chợ P2P, Đấu giá Xu &amp; Tặng quà</span>
            <span
              className="badge"
              style={{
                background: 'rgba(56, 189, 248, 0.14)',
                color: '#38bdf8',
                fontSize: 11,
              }}
            >
              Phí sàn {feePercentLabel}% · Tặng quà 0%
            </span>
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>
            Giao dịch vật phẩm sưu tầm an toàn bằng ký quỹ Xu giữa người chơi đã đăng ký.
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span
            className="badge"
            style={{
              background: 'rgba(234, 179, 8, 0.16)',
              color: '#facc15',
              padding: '6px 10px',
              fontWeight: 700,
            }}
          >
            <Coins size={14} /> {displayPoints} xu
          </span>
          <button
            type="button"
            className="btn btn-secondary"
            style={{ padding: '6px 11px', fontSize: 12.5 }}
            onClick={() => loadMarketState(false)}
            disabled={loading}
          >
            <RefreshCw size={13} /> {loading ? 'Đang tải...' : 'Làm mới'}
          </button>
        </div>
      </div>

      {/* Guest mode banner */}
      {!isRegistered && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 10,
            padding: '10px 12px',
            borderRadius: 10,
            background: 'rgba(245, 158, 11, 0.12)',
            border: '1px solid rgba(245, 158, 11, 0.42)',
            fontSize: 12.5,
            color: '#fde68a',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: '1 1 220px', minWidth: 0 }}>
            <Lock size={16} color="#f59e0b" style={{ flexShrink: 0 }} />
            <span style={{ lineHeight: 1.4 }}>
              Bạn đang ở chế độ <strong>Khách</strong>. Bạn có thể xem chợ và lịch sử giao dịch, nhưng cần{' '}
              <strong>đăng nhập / đăng ký</strong> để mua bán, đấu giá Xu hoặc tặng quà P2P.
            </span>
          </div>
          {onRequireLogin && (
            <button
              type="button"
              className="btn"
              style={{ padding: '6px 12px', fontSize: 12.5, flexShrink: 0 }}
              onClick={onRequireLogin}
            >
              <LogIn size={14} /> Đăng nhập / Đăng ký
            </button>
          )}
        </div>
      )}

      {/* Feedback banners */}
      {errorMsg && (
        <div
          className="badge badge-red"
          style={{
            padding: '9px 12px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            whiteSpace: 'normal',
            lineHeight: 1.4,
          }}
        >
          <span style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
            <AlertCircle size={15} style={{ flexShrink: 0 }} />
            <span style={{ overflowWrap: 'anywhere' }}>{errorMsg}</span>
          </span>
          <button
            type="button"
            className="ghost-btn"
            style={{ padding: '2px 6px', color: 'inherit', fontSize: 12 }}
            onClick={() => setErrorMsg('')}
          >
            ✕
          </button>
        </div>
      )}

      {successMsg && (
        <div
          className="badge badge-green"
          style={{
            padding: '9px 12px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            whiteSpace: 'normal',
            lineHeight: 1.4,
          }}
        >
          <span style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
            <CheckCircle2 size={15} style={{ flexShrink: 0 }} />
            <span style={{ overflowWrap: 'anywhere' }}>{successMsg}</span>
          </span>
          <button
            type="button"
            className="ghost-btn"
            style={{ padding: '2px 6px', color: 'inherit', fontSize: 12 }}
            onClick={() => setSuccessMsg('')}
          >
            ✕
          </button>
        </div>
      )}

      {/* Sub-tabs navigation */}
      <div className="tab-strip" style={{ gap: 6 }}>
        <button
          type="button"
          className={`tab-item ${subTab === 'listings' ? 'active' : ''}`}
          onClick={() => {
            clearFeedback();
            setSubTab('listings');
          }}
        >
          <Tag size={14} /> Chợ niêm yết ({activeListings.length})
        </button>
        <button
          type="button"
          className={`tab-item ${subTab === 'auctions' ? 'active' : ''}`}
          onClick={() => {
            clearFeedback();
            setSubTab('auctions');
          }}
        >
          <Gavel size={14} /> Đấu giá Xu ({activeAuctions.length})
        </button>
        <button
          type="button"
          className={`tab-item ${subTab === 'inventory' ? 'active' : ''}`}
          onClick={() => {
            clearFeedback();
            setSubTab('inventory');
          }}
        >
          <Package size={14} /> Kho &amp; Đăng bán / Tặng ({inventoryItems.length})
        </button>
        <button
          type="button"
          className={`tab-item ${subTab === 'history' ? 'active' : ''}`}
          onClick={() => {
            clearFeedback();
            setSubTab('history');
          }}
        >
          <History size={14} /> Lịch sử ({historyEntries.length})
        </button>
      </div>

      {/* Rarity filter for listings & auctions */}
      {(subTab === 'listings' || subTab === 'auctions') && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Độ hiếm:</span>
          {[
            { id: 'all', label: 'Tất cả' },
            { id: 'common', label: 'Phổ thông' },
            { id: 'rare', label: 'Hiếm' },
            { id: 'epic', label: 'Sử thi' },
            { id: 'legendary', label: 'Huyền thoại' },
          ].map((opt) => (
            <button
              key={opt.id}
              type="button"
              className={`ghost-btn ${rarityFilter === opt.id ? 'active' : ''}`}
              style={{ padding: '4px 9px', fontSize: 12 }}
              onClick={() => setRarityFilter(opt.id)}
            >
              {opt.label}
            </button>
          ))}
        </div>
      )}

      {/* 1. FIXED PRICE LISTINGS */}
      {subTab === 'listings' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {activeListings.length === 0 ? (
            <div
              style={{
                padding: 20,
                textAlign: 'center',
                borderRadius: 10,
                background: 'var(--bg-input)',
                border: '1px dashed var(--border)',
                fontSize: 13,
                color: 'var(--text-secondary)',
              }}
            >
              Hiện chưa có vật phẩm nào được niêm yết. Vào mục <strong>Kho &amp; Đăng bán / Tặng</strong> để rao bán vật phẩm của bạn!
            </div>
          ) : (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 260px), 1fr))',
                gap: 12,
              }}
            >
              {activeListings.map((listing) => {
                const isSeller = sameUser(listing.seller, username);
                const feeXu = Math.floor(listing.priceXu * feeRate);
                const netXu = listing.priceXu - feeXu;
                const canAfford = displayPoints >= listing.priceXu;
                const isBusy =
                  busyAction === `buy:${listing.id}` || busyAction === `cancel-listing:${listing.id}`;

                return (
                  <div
                    key={listing.id}
                    style={{
                      background: 'var(--bg-input)',
                      border: '1px solid var(--border)',
                      borderRadius: 12,
                      padding: 13,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 10,
                      justifyContent: 'space-between',
                      minWidth: 0,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, minWidth: 0 }}>
                      {renderItemBadgeIcon(listing.itemId, listing.itemType)}
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div
                          style={{
                            fontWeight: 700,
                            fontSize: 13.5,
                            overflowWrap: 'anywhere',
                          }}
                        >
                          {listing.itemName}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
                          {renderRarityPill(listing.rarity)}
                          <span className="badge" style={{ fontSize: 10.5 }}>
                            {getTypeLabel(listing.itemType)}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 4,
                        fontSize: 12,
                        color: 'var(--text-secondary)',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                        <span>Người bán:</span>
                        <strong style={{ color: 'var(--text-primary)', overflowWrap: 'anywhere' }}>
                          {listing.seller}
                          {isSeller ? ' (Bạn)' : ''}
                        </strong>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                        <span>Giá niêm yết:</span>
                        <strong style={{ color: '#facc15', fontSize: 13 }}>{listing.priceXu} xu</strong>
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                        Phí sàn {feePercentLabel}% ({feeXu} xu) · Người bán nhận {netXu} xu
                      </div>
                    </div>

                    {isSeller ? (
                      <button
                        type="button"
                        className="btn btn-secondary"
                        disabled={!isRegistered || isBusy}
                        onClick={() => handleCancelListing(listing)}
                      >
                        {isBusy ? 'Đang hủy...' : 'Hủy'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className={`btn ${isRegistered && canAfford ? '' : 'btn-secondary'}`}
                        disabled={!isRegistered || !canAfford || isBusy}
                        onClick={() => handleBuyListing(listing)}
                      >
                        <ShoppingBag size={14} />
                        {!isRegistered
                          ? 'Đăng nhập để mua'
                          : isBusy
                            ? 'Đang xử lý...'
                            : canAfford
                              ? `Mua ngay (${listing.priceXu} xu)`
                              : `Thiếu ${listing.priceXu - displayPoints} xu`}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 2. TIMED AUCTIONS */}
      {subTab === 'auctions' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {filteredAuctions.length === 0 ? (
            <div
              style={{
                padding: 20,
                textAlign: 'center',
                borderRadius: 10,
                background: 'var(--bg-input)',
                border: '1px dashed var(--border)',
                fontSize: 13,
                color: 'var(--text-secondary)',
              }}
            >
              Chưa có phiên đấu giá nào đang mở. Vào <strong>Kho &amp; Đăng bán / Tặng</strong> để tạo phiên đấu giá Xu!
            </div>
          ) : (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 280px), 1fr))',
                gap: 12,
              }}
            >
              {filteredAuctions.map((auction) => {
                const isSeller = sameUser(auction.seller, username);
                const isHighest = sameUser(auction.highestBidder, username);
                const hasBids = auction.bids.length > 0;
                const displayBid = hasBids ? auction.currentBidXu : auction.startPriceXu;
                const minNextBid = hasBids
                  ? auction.currentBidXu + auction.minIncrementXu
                  : auction.startPriceXu;
                const countdown = formatCountdown(auction.endsAt, nowMs);
                const bidValue = bidInputs[auction.id] ?? String(minNextBid);
                const isBusy =
                  busyAction === `bid:${auction.id}` ||
                  busyAction === `settle:${auction.id}` ||
                  busyAction === `cancel-auction:${auction.id}`;

                return (
                  <div
                    key={auction.id}
                    style={{
                      background: 'var(--bg-input)',
                      border: countdown.expired
                        ? '1px solid rgba(245, 158, 11, 0.5)'
                        : '1px solid var(--border)',
                      borderRadius: 12,
                      padding: 13,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 10,
                      justifyContent: 'space-between',
                      minWidth: 0,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, minWidth: 0 }}>
                      {renderItemBadgeIcon(auction.itemId, auction.itemType)}
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 700, fontSize: 13.5, overflowWrap: 'anywhere' }}>
                          {auction.itemName}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
                          {renderRarityPill(auction.rarity)}
                          <span
                            className="badge"
                            style={{
                              background: countdown.expired
                                ? 'rgba(245, 158, 11, 0.16)'
                                : 'rgba(34, 197, 94, 0.14)',
                              color: countdown.expired ? '#fbbf24' : '#4ade80',
                              fontSize: 10.5,
                            }}
                          >
                            <Clock size={11} /> {countdown.text}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 4,
                        fontSize: 12,
                        color: 'var(--text-secondary)',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                        <span>Người bán:</span>
                        <strong style={{ color: 'var(--text-primary)' }}>
                          {auction.seller}
                          {isSeller ? ' (Bạn)' : ''}
                        </strong>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                        <span>{hasBids ? 'Giá cao nhất:' : 'Giá khởi điểm:'}</span>
                        <strong style={{ color: '#facc15', fontSize: 13 }}>{displayBid} xu</strong>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                        <span>Giá đặt kế tiếp tối thiểu:</span>
                        <strong style={{ color: '#38bdf8' }}>
                          {minNextBid} xu (+{auction.minIncrementXu})
                        </strong>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                        <span>Dẫn đầu ({auction.bids.length} lượt):</span>
                        <strong style={{ color: isHighest ? '#4ade80' : 'var(--text-primary)' }}>
                          {auction.highestBidder
                            ? `${auction.highestBidder}${isHighest ? ' (Bạn)' : ''}`
                            : 'Chưa có'}
                        </strong>
                      </div>
                      <div style={{ fontSize: 11 }}>
                        Phí sàn {feePercentLabel}% khi chốt phiên có người thắng.
                      </div>
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                      {countdown.expired ? (
                        <button
                          type="button"
                          className="btn btn-success"
                          disabled={!isRegistered || isBusy}
                          onClick={() => handleSettleAuction(auction)}
                        >
                          <Gavel size={14} /> {isBusy ? 'Đang chốt...' : 'Chốt phiên'}
                        </button>
                      ) : !isSeller ? (
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          <input
                            type="number"
                            className="input"
                            min={minNextBid}
                            value={bidValue}
                            disabled={!isRegistered || isHighest || isBusy}
                            onChange={(e) =>
                              setBidInputs((prev) => ({ ...prev, [auction.id]: e.target.value }))
                            }
                            style={{ flex: '1 1 90px', minWidth: 80, padding: '7px 10px' }}
                            aria-label={`Số xu đặt giá cho ${auction.itemName}`}
                          />
                          <button
                            type="button"
                            className="btn"
                            disabled={!isRegistered || isHighest || isBusy}
                            onClick={() => handlePlaceBid(auction, minNextBid)}
                            style={{ flexShrink: 0 }}
                          >
                            <Gavel size={14} />
                            {isHighest ? 'Đang dẫn đầu' : isBusy ? 'Đang đặt...' : 'Đặt giá'}
                          </button>
                        </div>
                      ) : (
                        <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                          {hasBids
                            ? 'Phiên đang diễn ra và đã có người đặt giá.'
                            : 'Chưa có lượt đặt giá — bạn có thể hủy phiên.'}
                        </div>
                      )}

                      {isSeller && !hasBids && (
                        <button
                          type="button"
                          className="btn btn-secondary"
                          disabled={!isRegistered || isBusy}
                          onClick={() => handleCancelAuction(auction)}
                        >
                          {isBusy ? 'Đang hủy...' : 'Hủy'}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {endedAuctions.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--text-secondary)' }}>
                Phiên đấu giá đã kết thúc gần đây
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {endedAuctions.map((a) => (
                  <div
                    key={a.id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: 8,
                      padding: '8px 10px',
                      borderRadius: 9,
                      background: 'var(--bg-input)',
                      border: '1px solid var(--border)',
                      fontSize: 12,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                      <strong style={{ overflowWrap: 'anywhere' }}>{a.itemName}</strong>
                      <span className="badge" style={{ fontSize: 10.5 }}>
                        {a.status === 'cancelled'
                          ? 'Đã hủy'
                          : a.winner
                            ? `Thắng: ${a.winner} (${a.currentBidXu} xu)`
                            : '0 lượt đặt (Hoàn trả)'}
                      </span>
                    </div>
                    <span style={{ color: 'var(--text-secondary)', fontSize: 11 }}>
                      {formatTimestamp(a.settledAt || a.createdAt)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 3. INVENTORY & SELL / AUCTION / P2P GIFT */}
      {subTab === 'inventory' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {inventoryItems.length === 0 ? (
            <div
              style={{
                padding: 20,
                textAlign: 'center',
                borderRadius: 10,
                background: 'var(--bg-input)',
                border: '1px dashed var(--border)',
                fontSize: 13,
                color: 'var(--text-secondary)',
              }}
            >
              Kho vật phẩm của bạn đang trống. Hãy mua Khung/Huy hiệu trong <strong>Xu Shop</strong> hoặc nhận từ <strong>Battle Pass</strong>!
            </div>
          ) : (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 280px), 1fr))',
                gap: 12,
              }}
            >
              {inventoryItems.map((item) => {
                const isEscrowed = Boolean(item.escrowRef);
                const formOpen = activeItemForm?.instanceId === item.instanceId ? activeItemForm.mode : null;
                const previewSellPrice = Math.max(0, Math.floor(Number(sellPriceInput) || 0));
                const previewSellNet = previewSellPrice - Math.floor(previewSellPrice * feeRate);

                return (
                  <div
                    key={item.instanceId}
                    style={{
                      background: 'var(--bg-input)',
                      border: isEscrowed
                        ? '1px solid rgba(245, 158, 11, 0.45)'
                        : '1px solid var(--border)',
                      borderRadius: 12,
                      padding: 13,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 10,
                      minWidth: 0,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, minWidth: 0 }}>
                      {renderItemBadgeIcon(item.itemId, item.type)}
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 700, fontSize: 13.5, overflowWrap: 'anywhere' }}>
                          {item.name}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
                          {renderRarityPill(item.rarity)}
                          <span className="badge" style={{ fontSize: 10.5 }}>
                            {getTypeLabel(item.type)}
                          </span>
                          {isEscrowed && (
                            <span
                              className="badge"
                              style={{
                                background: 'rgba(245, 158, 11, 0.16)',
                                color: '#fbbf24',
                                fontSize: 10.5,
                              }}
                              title={`Escrow: ${item.escrowRef}`}
                            >
                              <Lock size={10} /> Đang ký quỹ ({item.escrowRef})
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
                      <span>Nguồn: {getSourceLabel(item.acquiredFrom)}</span>
                      <span>{formatTimestamp(item.acquiredAt)}</span>
                    </div>

                    {isEscrowed ? (
                      <div style={{ fontSize: 12, color: '#fbbf24' }}>
                        Vật phẩm đang khóa trên Chợ/Đấu giá. Hủy phiên để mở khóa.
                      </div>
                    ) : (
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          className={`btn ${formOpen === 'sell' ? '' : 'btn-secondary'}`}
                          style={{ flex: '1 1 85px', padding: '7px 9px', fontSize: 12 }}
                          disabled={!isRegistered}
                          onClick={() => openItemForm(item, 'sell')}
                        >
                          <Tag size={13} /> Đăng bán
                        </button>
                        <button
                          type="button"
                          className={`btn ${formOpen === 'auction' ? '' : 'btn-secondary'}`}
                          style={{ flex: '1 1 95px', padding: '7px 9px', fontSize: 12 }}
                          disabled={!isRegistered}
                          onClick={() => openItemForm(item, 'auction')}
                        >
                          <Gavel size={13} /> Mở đấu giá
                        </button>
                        <button
                          type="button"
                          className={`btn ${formOpen === 'gift' ? '' : 'btn-secondary'}`}
                          style={{ flex: '1 1 85px', padding: '7px 9px', fontSize: 12 }}
                          disabled={!isRegistered}
                          onClick={() => openItemForm(item, 'gift')}
                        >
                          <Gift size={13} /> Tặng P2P
                        </button>
                      </div>
                    )}

                    {/* Inline form: Đăng bán */}
                    {!isEscrowed && formOpen === 'sell' && (
                      <div
                        style={{
                          borderTop: '1px solid var(--border)',
                          paddingTop: 10,
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 8,
                        }}
                      >
                        <label style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                          Giá bán (Xu) — phí sàn {feePercentLabel}%:
                        </label>
                        <input
                          type="number"
                          className="input"
                          min={1}
                          max={100000}
                          value={sellPriceInput}
                          onChange={(e) => setSellPriceInput(e.target.value)}
                          placeholder="Nhập giá Xu"
                        />
                        <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                          Thực nhận sau phí: <strong style={{ color: '#4ade80' }}>{previewSellNet} xu</strong>
                        </div>
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button
                            type="button"
                            className="btn"
                            style={{ flex: 1 }}
                            disabled={busyAction === `list:${item.instanceId}`}
                            onClick={() => handleCreateListing(item)}
                          >
                            {busyAction === `list:${item.instanceId}` ? 'Đang đăng...' : 'Xác nhận đăng bán'}
                          </button>
                          <button
                            type="button"
                            className="btn btn-secondary"
                            onClick={() => setActiveItemForm(null)}
                          >
                            Đóng
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Inline form: Mở đấu giá */}
                    {!isEscrowed && formOpen === 'auction' && (
                      <div
                        style={{
                          borderTop: '1px solid var(--border)',
                          paddingTop: 10,
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 8,
                        }}
                      >
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                          <div>
                            <label style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                              Giá khởi điểm (Xu)
                            </label>
                            <input
                              type="number"
                              className="input"
                              min={1}
                              max={100000}
                              value={auctionStartInput}
                              onChange={(e) => setAuctionStartInput(e.target.value)}
                            />
                          </div>
                          <div>
                            <label style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                              Bước giá tối thiểu
                            </label>
                            <input
                              type="number"
                              className="input"
                              min={1}
                              max={10000}
                              value={auctionIncrementInput}
                              onChange={(e) => setAuctionIncrementInput(e.target.value)}
                            />
                          </div>
                        </div>
                        <div>
                          <label style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                            Thời lượng (phút)
                          </label>
                          <input
                            type="number"
                            className="input"
                            min={1}
                            max={10080}
                            value={auctionDurationInput}
                            onChange={(e) => setAuctionDurationInput(e.target.value)}
                          />
                        </div>
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button
                            type="button"
                            className="btn"
                            style={{ flex: 1 }}
                            disabled={busyAction === `auction:${item.instanceId}`}
                            onClick={() => handleCreateAuction(item)}
                          >
                            {busyAction === `auction:${item.instanceId}` ? 'Đang tạo...' : 'Xác nhận mở đấu giá'}
                          </button>
                          <button
                            type="button"
                            className="btn btn-secondary"
                            onClick={() => setActiveItemForm(null)}
                          >
                            Đóng
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Inline form: Tặng P2P */}
                    {!isEscrowed && formOpen === 'gift' && (
                      <div
                        style={{
                          borderTop: '1px solid var(--border)',
                          paddingTop: 10,
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 8,
                        }}
                      >
                        <label style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                          Người nhận (tên tài khoản, 0% phí):
                        </label>
                        <input
                          type="text"
                          className="input"
                          list="market-gift-recipients"
                          value={giftRecipientInput}
                          onChange={(e) => setGiftRecipientInput(e.target.value)}
                          placeholder="Nhập username người nhận..."
                        />
                        <input
                          type="text"
                          className="input"
                          maxLength={140}
                          value={giftMessageInput}
                          onChange={(e) => setGiftMessageInput(e.target.value)}
                          placeholder="Lời nhắn kèm theo (tùy chọn)"
                        />
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button
                            type="button"
                            className="btn btn-success"
                            style={{ flex: 1 }}
                            disabled={busyAction === `gift:${item.instanceId}`}
                            onClick={() => handleSendGift(item)}
                          >
                            <Send size={13} />
                            {busyAction === `gift:${item.instanceId}` ? 'Đang gửi...' : 'Gửi tặng ngay'}
                          </button>
                          <button
                            type="button"
                            className="btn btn-secondary"
                            onClick={() => setActiveItemForm(null)}
                          >
                            Đóng
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <datalist id="market-gift-recipients">
            {onlineSuggestions.map((u) => (
              <option key={u} value={u} />
            ))}
          </datalist>
        </div>
      )}

      {/* 4. MARKET HISTORY */}
      {subTab === 'history' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {historyEntries.length === 0 ? (
            <div
              style={{
                padding: 20,
                textAlign: 'center',
                borderRadius: 10,
                background: 'var(--bg-input)',
                border: '1px dashed var(--border)',
                fontSize: 13,
                color: 'var(--text-secondary)',
              }}
            >
              Chưa có lịch sử giao dịch P2P nào.
            </div>
          ) : (
            historyEntries.map((entry) => {
              const kindBadge =
                entry.kind === 'gift'
                  ? { label: 'Tặng P2P', color: '#f472b6', bg: 'rgba(236, 72, 153, 0.16)' }
                  : entry.kind === 'auction'
                    ? { label: 'Đấu giá', color: '#c084fc', bg: 'rgba(168, 85, 247, 0.16)' }
                    : entry.kind === 'auction_expired'
                      ? { label: 'Hết hạn (0 lượt)', color: '#fbbf24', bg: 'rgba(245, 158, 11, 0.16)' }
                      : { label: 'Mua bán', color: '#38bdf8', bg: 'rgba(56, 189, 248, 0.16)' };

              return (
                <div
                  key={entry.id}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: 8,
                    padding: '10px 12px',
                    borderRadius: 10,
                    background: 'var(--bg-input)',
                    border: '1px solid var(--border)',
                    fontSize: 12.5,
                  }}
                >
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0, flex: '1 1 220px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                      <span
                        className="badge"
                        style={{ background: kindBadge.bg, color: kindBadge.color, fontSize: 10.5 }}
                      >
                        {kindBadge.label}
                      </span>
                      <strong style={{ overflowWrap: 'anywhere' }}>{entry.itemName}</strong>
                    </div>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 5,
                        flexWrap: 'wrap',
                        fontSize: 12,
                        color: 'var(--text-secondary)',
                      }}
                    >
                      <span style={{ color: 'var(--text-primary)', fontWeight: 600 }}>{entry.from}</span>
                      <ArrowRight size={12} />
                      <span style={{ color: 'var(--text-primary)', fontWeight: 600 }}>{entry.to}</span>
                      {entry.message && (
                        <span style={{ fontStyle: 'italic', overflowWrap: 'anywhere' }}>
                          — &ldquo;{entry.message}&rdquo;
                        </span>
                      )}
                    </div>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 2 }}>
                    <span
                      style={{
                        fontWeight: 700,
                        color:
                          entry.kind === 'auction_expired'
                            ? '#fbbf24'
                            : entry.priceXu > 0
                              ? '#facc15'
                              : '#f472b6',
                      }}
                    >
                      {entry.kind === 'auction_expired'
                        ? 'Hoàn trả vật phẩm'
                        : entry.priceXu > 0
                          ? `${entry.priceXu} xu`
                          : 'Miễn phí (0 xu)'}
                    </span>
                    <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                      {entry.feeXu > 0 ? `Phí ${entry.feeXu} xu · ` : ''}
                      {formatTimestamp(entry.at)}
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
