export type PeerConnectionStatus = 'connecting' | 'connected' | 'reconnecting' | 'failed' | 'closed';

export const DEFAULT_ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
];

export function supportsDisplayMedia(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    typeof navigator.mediaDevices !== 'undefined' &&
    typeof navigator.mediaDevices.getDisplayMedia === 'function'
  );
}

export function supportsSetSinkId(el?: HTMLMediaElement | null): boolean {
  if (el) {
    return typeof (el as HTMLMediaElement & { setSinkId?: (id: string) => Promise<void> }).setSinkId === 'function';
  }
  return (
    typeof HTMLMediaElement !== 'undefined' &&
    typeof (HTMLMediaElement.prototype as HTMLMediaElement & { setSinkId?: (id: string) => Promise<void> }).setSinkId === 'function'
  );
}

export async function applyAudioSinkId(el: HTMLMediaElement | null, sinkId: string): Promise<boolean> {
  if (!el || !sinkId) return false;
  const target = el as HTMLMediaElement & { setSinkId?: (id: string) => Promise<void> };
  if (typeof target.setSinkId !== 'function') return false;
  try {
    await target.setSinkId(sinkId);
    return true;
  } catch {
    return false;
  }
}

export async function fetchIceServers(serverUrl?: string): Promise<RTCIceServer[]> {
  const base = (serverUrl || '').trim().replace(/\/$/, '');
  if (!base) return DEFAULT_ICE_SERVERS;

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? window.setTimeout(() => controller.abort(), 4000) : null;
  try {
    const res = await fetch(`${base}/api/config/public`, {
      cache: 'no-store',
      signal: controller?.signal,
    });
    if (!res.ok) return DEFAULT_ICE_SERVERS;
    const data = await res.json();
    if (Array.isArray(data?.iceServers) && data.iceServers.length > 0) {
      return data.iceServers;
    }
  } catch {
    // Fall back to public Google STUN servers
  } finally {
    if (timer !== null) window.clearTimeout(timer);
  }
  return DEFAULT_ICE_SERVERS;
}

export function isPolitePeer(localId: string | undefined, remoteId: string): boolean {
  if (!localId) return true;
  return localId < remoteId;
}

export interface PeerSessionOptions {
  peerId: string;
  iceServers: RTCIceServer[];
  polite: boolean;
  onSignal: (peerId: string, signal: RTCSessionDescription | RTCIceCandidate | { type: 'candidate'; candidate: RTCIceCandidate }) => void;
  onTrack?: (peerId: string, event: RTCTrackEvent) => void;
  onStatusChange?: (peerId: string, status: PeerConnectionStatus) => void;
  allowIceRestartOffer?: boolean;
}

export class PeerSession {
  readonly peerId: string;
  readonly pc: RTCPeerConnection;
  readonly polite: boolean;

  private makingOffer = false;
  private ignoreOffer = false;
  private pendingCandidates: RTCIceCandidateInit[] = [];
  private status: PeerConnectionStatus = 'connecting';
  private iceRestartCount = 0;
  private disconnectTimer: number | null = null;
  private closed = false;
  private readonly onSignal: PeerSessionOptions['onSignal'];
  private readonly onTrack?: PeerSessionOptions['onTrack'];
  private readonly onStatusChange?: PeerSessionOptions['onStatusChange'];
  private readonly allowIceRestartOffer: boolean;

  constructor(opts: PeerSessionOptions) {
    this.peerId = opts.peerId;
    this.polite = opts.polite;
    this.onSignal = opts.onSignal;
    this.onTrack = opts.onTrack;
    this.onStatusChange = opts.onStatusChange;
    this.allowIceRestartOffer = opts.allowIceRestartOffer !== false;

    this.pc = new RTCPeerConnection({
      iceServers: opts.iceServers.length > 0 ? opts.iceServers : DEFAULT_ICE_SERVERS,
    });

    this.pc.onicecandidate = (e) => {
      if (this.closed || !e.candidate) return;
      this.onSignal(this.peerId, { type: 'candidate', candidate: e.candidate });
    };

    this.pc.ontrack = (e) => {
      if (this.closed) return;
      this.onTrack?.(this.peerId, e);
    };

    this.pc.oniceconnectionstatechange = () => {
      this.handleConnectionStateUpdate();
    };

    this.pc.onconnectionstatechange = () => {
      this.handleConnectionStateUpdate();
    };
  }

  getStatus(): PeerConnectionStatus {
    return this.status;
  }

  private setStatus(next: PeerConnectionStatus) {
    if (this.status === next) return;
    this.status = next;
    this.onStatusChange?.(this.peerId, next);
  }

  private clearDisconnectTimer() {
    if (this.disconnectTimer !== null) {
      window.clearTimeout(this.disconnectTimer);
      this.disconnectTimer = null;
    }
  }

  private handleConnectionStateUpdate() {
    if (this.closed) return;
    const iceState = this.pc.iceConnectionState;
    const connState = this.pc.connectionState;

    if (iceState === 'closed' || connState === 'closed') {
      this.clearDisconnectTimer();
      this.setStatus('closed');
      return;
    }

    if (iceState === 'connected' || iceState === 'completed' || connState === 'connected') {
      this.clearDisconnectTimer();
      this.iceRestartCount = 0;
      this.setStatus('connected');
      return;
    }

    if (iceState === 'failed' || connState === 'failed') {
      this.clearDisconnectTimer();
      this.attemptIceRestart();
      return;
    }

    if (iceState === 'disconnected') {
      this.setStatus('reconnecting');
      if (this.disconnectTimer === null) {
        this.disconnectTimer = window.setTimeout(() => {
          this.disconnectTimer = null;
          if (!this.closed && this.pc.iceConnectionState === 'disconnected') {
            this.attemptIceRestart();
          }
        }, 2500);
      }
      return;
    }

    this.setStatus('connecting');
  }

  private attemptIceRestart() {
    if (this.closed) return;
    if (!this.allowIceRestartOffer || this.iceRestartCount >= 2) {
      this.setStatus('failed');
      return;
    }
    this.iceRestartCount += 1;
    this.setStatus('reconnecting');
    try {
      if (typeof this.pc.restartIce === 'function') {
        this.pc.restartIce();
      }
    } catch {
      // ignore restartIce errors on older engines
    }
    void this.sendOffer({ iceRestart: true });
  }

  addTracks(stream: MediaStream) {
    this.addStreamTracks(stream);
  }

  addStreamTracks(stream: MediaStream | null | undefined): boolean {
    if (this.closed || !stream) return false;
    const existingTrackIds = new Set(
      this.pc
        .getSenders()
        .map((s) => s.track?.id)
        .filter((id): id is string => Boolean(id))
    );
    let added = false;
    for (const track of stream.getTracks()) {
      if (!existingTrackIds.has(track.id)) {
        try {
          this.pc.addTrack(track, stream);
          existingTrackIds.add(track.id);
          added = true;
        } catch {
          // ignore track add error on closing/renegotiating connection
        }
      }
    }
    return added;
  }

  removeStreamTracks(stream: MediaStream | null | undefined): boolean {
    if (this.closed || !stream) return false;
    const trackIds = new Set(stream.getTracks().map((t) => t.id));
    if (trackIds.size === 0) return false;
    let removed = false;
    for (const sender of this.pc.getSenders()) {
      if (sender.track && trackIds.has(sender.track.id)) {
        try {
          this.pc.removeTrack(sender);
          removed = true;
        } catch {
          // ignore
        }
      }
    }
    return removed;
  }

  async sendOffer(options?: RTCOfferOptions) {
    if (this.closed || this.makingOffer) return;
    if (this.pc.signalingState === 'closed') return;
    try {
      this.makingOffer = true;
      const offer = await this.pc.createOffer(options);
      if (this.closed) return;
      await this.pc.setLocalDescription(offer);
      if (this.pc.localDescription) {
        this.onSignal(this.peerId, this.pc.localDescription);
      }
    } catch {
      // ignore transient offer error
    } finally {
      this.makingOffer = false;
    }
  }

  private async flushPendingCandidates() {
    if (this.closed || !this.pc.remoteDescription || !this.pc.remoteDescription.type) return;
    const queued = this.pendingCandidates.splice(0, this.pendingCandidates.length);
    for (const candidate of queued) {
      try {
        await this.pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {
        // ignore stale ICE candidate
      }
    }
  }

  async handleSignal(signal: any) {
    if (this.closed || !signal) return;
    try {
      if (signal.type === 'offer' || signal.type === 'answer') {
        const isOffer = signal.type === 'offer';
        const offerCollision = isOffer && (this.makingOffer || this.pc.signalingState !== 'stable');
        this.ignoreOffer = !this.polite && offerCollision;
        if (this.ignoreOffer) return;

        if (offerCollision && this.polite && this.pc.signalingState === 'have-local-offer') {
          await this.pc.setLocalDescription({ type: 'rollback' }).catch(() => {});
        }

        await this.pc.setRemoteDescription(new RTCSessionDescription(signal));
        await this.flushPendingCandidates();

        if (isOffer) {
          const answer = await this.pc.createAnswer();
          if (this.closed) return;
          await this.pc.setLocalDescription(answer);
          if (this.pc.localDescription) {
            this.onSignal(this.peerId, this.pc.localDescription);
          }
        }
      } else if ((signal.type === 'candidate' && signal.candidate) || signal.candidate) {
        const cand = signal.candidate as RTCIceCandidateInit;
        if (this.ignoreOffer) return;
        if (!this.pc.remoteDescription || !this.pc.remoteDescription.type) {
          this.pendingCandidates.push(cand);
        } else {
          await this.pc.addIceCandidate(new RTCIceCandidate(cand));
        }
      }
    } catch {
      // ignore out-of-order or stale WebRTC signaling
    }
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.clearDisconnectTimer();
    this.pendingCandidates = [];
    this.pc.onicecandidate = null;
    this.pc.ontrack = null;
    this.pc.oniceconnectionstatechange = null;
    this.pc.onconnectionstatechange = null;
    try {
      this.pc.close();
    } catch {
      // ignore
    }
    this.setStatus('closed');
  }
}

export interface PeerManager {
  setIceServers: (servers: RTCIceServer[]) => void;
  getIceServers: () => RTCIceServer[];
  getOrCreate: (
    peerId: string,
    opts: Omit<PeerSessionOptions, 'peerId' | 'iceServers'>
  ) => { session: PeerSession; created: boolean };
  get: (peerId: string) => PeerSession | undefined;
  has: (peerId: string) => boolean;
  remove: (peerId: string) => void;
  values: () => PeerSession[];
  entries: () => [string, PeerSession][];
  renegotiateAll: () => Promise<void>;
  closeAll: () => void;
}

export function createPeerManager(initialIceServers: RTCIceServer[] = DEFAULT_ICE_SERVERS): PeerManager {
  let iceServers = initialIceServers.length > 0 ? initialIceServers : DEFAULT_ICE_SERVERS;
  const sessions = new Map<string, PeerSession>();

  return {
    setIceServers(servers: RTCIceServer[]) {
      if (Array.isArray(servers) && servers.length > 0) {
        iceServers = servers;
      }
    },
    getIceServers() {
      return iceServers;
    },
    getOrCreate(peerId: string, opts: Omit<PeerSessionOptions, 'peerId' | 'iceServers'>) {
      const existing = sessions.get(peerId);
      if (existing) return { session: existing, created: false };
      const session = new PeerSession({
        ...opts,
        peerId,
        iceServers,
      });
      sessions.set(peerId, session);
      return { session, created: true };
    },
    get(peerId: string) {
      return sessions.get(peerId);
    },
    has(peerId: string) {
      return sessions.has(peerId);
    },
    remove(peerId: string) {
      const s = sessions.get(peerId);
      if (s) {
        s.close();
        sessions.delete(peerId);
      }
    },
    values() {
      return Array.from(sessions.values());
    },
    entries() {
      return Array.from(sessions.entries());
    },
    async renegotiateAll() {
      await Promise.all(Array.from(sessions.values()).map((s) => s.sendOffer()));
    },
    closeAll() {
      for (const s of sessions.values()) {
        s.close();
      }
      sessions.clear();
    },
  };
}
