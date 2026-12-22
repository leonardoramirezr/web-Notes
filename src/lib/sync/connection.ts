/** The WebSocket connection with Simperium: heartbeat and reconnection. It knows nothing about notes. */

/** Seconds without messages before asking the server whether it is still there. */
const HEARTBEAT_DELAY = 4_000;
/** How long the server may stay silent before the connection is considered lost. */
const SILENCE_LIMIT = 12_000;
const FIRST_RETRY_DELAY = 1_000;
const MAXIMUM_RETRY_DELAY = 30_000;

export interface ConnectionEvents {
  onOpen(): void;
  onClose(): void;
  /** A message for the only channel this app opens. */
  onMessage(message: string): void;
}

export class Connection {
  private socket: WebSocket | null = null;
  private active = false;
  private attempts = 0;
  private beat = 0;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private heartbeatTimer: ReturnType<typeof setTimeout> | undefined;
  private silenceTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly url: string,
    private readonly events: ConnectionEvents,
  ) {}

  start(): void {
    if (this.active) {
      return;
    }
    this.active = true;
    globalThis.addEventListener?.('online', this.reconnectNow);
    globalThis.addEventListener?.('offline', this.drop);
    globalThis.document?.addEventListener('visibilitychange', this.wake);
    this.connect();
  }

  stop(): void {
    this.active = false;
    globalThis.removeEventListener?.('online', this.reconnectNow);
    globalThis.removeEventListener?.('offline', this.drop);
    globalThis.document?.removeEventListener('visibilitychange', this.wake);
    clearTimeout(this.retryTimer);
    this.drop();
  }

  send(message: string): void {
    if (this.socket?.readyState === WebSocket.OPEN) {
      this.socket.send(`0:${message}`);
    }
  }

  /** Closes the connection and tries again later. */
  retry(): void {
    this.drop();
  }

  /** Skips the wait before the next attempt, for example when the device is online again. */
  readonly reconnectNow = (): void => {
    if (this.active && this.socket === null) {
      this.attempts = 0;
      clearTimeout(this.retryTimer);
      this.connect();
    }
  };

  /** Phones suspend hidden pages, so the connection is often lost when the app returns. */
  private readonly wake = (): void => {
    if (!document.hidden) {
      this.reconnectNow();
    }
  };

  private connect(): void {
    const socket = new WebSocket(this.url);
    this.socket = socket;
    // The silence limit also covers a connection that never opens.
    this.restartSilenceTimer();
    socket.onopen = () => {
      if (socket === this.socket) {
        this.attempts = 0;
        this.restartHeartbeat();
        this.events.onOpen();
      }
    };
    socket.onmessage = (event) => {
      if (socket === this.socket) {
        this.receive(String(event.data));
      }
    };
    socket.onclose = () => {
      if (socket === this.socket) {
        this.drop();
      }
    };
  }

  /** Forgets the current socket without waiting for it to close, and plans the next attempt. */
  private readonly drop = (): void => {
    const socket = this.socket;
    this.socket = null;
    clearTimeout(this.heartbeatTimer);
    clearTimeout(this.silenceTimer);
    if (socket) {
      socket.onopen = socket.onmessage = socket.onclose = null;
      socket.close();
      this.events.onClose();
    }
    clearTimeout(this.retryTimer);
    if (this.active) {
      const delay = Math.min(MAXIMUM_RETRY_DELAY, FIRST_RETRY_DELAY * 2 ** this.attempts);
      this.attempts += 1;
      this.retryTimer = setTimeout(() => this.connect(), delay);
    }
  };

  private receive(data: string): void {
    this.restartHeartbeat();
    this.restartSilenceTimer();
    const marker = data.indexOf(':');
    const prefix = data.slice(0, marker);
    const message = data.slice(marker + 1);
    if (prefix === 'h') {
      this.beat = Number(message) || this.beat;
    } else if (prefix === '0') {
      this.events.onMessage(message);
    }
  }

  private restartHeartbeat(): void {
    clearTimeout(this.heartbeatTimer);
    this.heartbeatTimer = setTimeout(() => {
      if (this.socket?.readyState === WebSocket.OPEN) {
        this.beat += 1;
        this.socket.send(`h:${this.beat}`);
      }
      this.restartHeartbeat();
    }, HEARTBEAT_DELAY);
  }

  private restartSilenceTimer(): void {
    clearTimeout(this.silenceTimer);
    this.silenceTimer = setTimeout(this.drop, SILENCE_LIMIT);
  }
}
