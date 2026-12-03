import { Client, type IMessage, type StompSubscription } from "@stomp/stompjs";
import { useSyncExternalStore } from "react";
import type { PresenceStatus } from "../../features/channel/channelApi";
import type { ChatMessage } from "../../features/chat/messageApi";
import { getAccessToken, refreshAccessToken } from "../api/httpClient";

export type ConnectionState = "disconnected" | "connecting" | "connected";

export interface MessageRealtimeEvent {
  kind: "CREATED" | "EDITED" | "DELETED" | "REACTIONS_UPDATED" | "PIN_UPDATED";
  channelId: string;
  message: ChatMessage;
}

export interface TypingRealtimeEvent {
  channelId: string;
  userId: string;
  displayName: string;
  expiresAt: string;
}

export interface PresenceRealtimeEvent {
  workspaceId: string;
  userId: string;
  online: boolean;
  status?: PresenceStatus;
  customEmoji?: string | null;
  customText?: string | null;
  customExpiresAt?: string | null;
}

interface ActiveListener {
  destination: string;
  handler: (body: string) => void;
  stompSub: StompSubscription | null;
}

let client: Client | null = null;
let heartbeatTimer: number | null = null;
let connectionState: ConnectionState = "disconnected";
let connectEpoch = 0;
let idleFlag = false;

const stateListeners = new Set<() => void>();
const epochListeners = new Set<() => void>();
const topicListeners = new Set<ActiveListener>();

function setConnectionState(next: ConnectionState) {
  if (connectionState === next) return;
  connectionState = next;
  for (const listener of stateListeners) {
    listener();
  }
}

function bumpConnectEpoch() {
  connectEpoch += 1;
  for (const listener of epochListeners) {
    listener();
  }
}

function getWsUrl(): string {
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${window.location.host}/ws`;
}

function attachSub(entry: ActiveListener) {
  if (!client || !client.connected) return;
  entry.stompSub?.unsubscribe();
  entry.stompSub = client.subscribe(entry.destination, (frame: IMessage) => {
    entry.handler(frame.body);
  });
}

function stopHeartbeatTimer() {
  if (heartbeatTimer !== null) {
    window.clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
}

function startHeartbeatTimer() {
  stopHeartbeatTimer();
  publishPresenceHeartbeat();
  heartbeatTimer = window.setInterval(() => {
    publishPresenceHeartbeat();
  }, 20000);
}

export function connectRealtime() {
  if (client?.active) return;

  setConnectionState("connecting");
  const nextClient = new Client({
    brokerURL: getWsUrl(),
    reconnectDelay: 2000,
    heartbeatIncoming: 10000,
    heartbeatOutgoing: 10000,
    beforeConnect: async () => {
      setConnectionState("connecting");
      let token = getAccessToken();
      if (!token) {
        token = await refreshAccessToken();
      }
      nextClient.connectHeaders = token ? { Authorization: `Bearer ${token}` } : {};
    },
    onConnect: () => {
      setConnectionState("connected");
      for (const entry of topicListeners) {
        attachSub(entry);
      }
      startHeartbeatTimer();
      bumpConnectEpoch();
    },
    onDisconnect: () => {
      stopHeartbeatTimer();
      setConnectionState("disconnected");
    },
    onWebSocketClose: () => {
      stopHeartbeatTimer();
      if (nextClient.active) {
        setConnectionState("connecting");
      } else {
        setConnectionState("disconnected");
      }
    },
    onStompError: async () => {
      await refreshAccessToken();
    },
  });

  client = nextClient;
  nextClient.activate();
}

export function disconnectRealtime() {
  stopHeartbeatTimer();
  for (const entry of topicListeners) {
    entry.stompSub?.unsubscribe();
    entry.stompSub = null;
  }
  const active = client;
  client = null;
  setConnectionState("disconnected");
  if (active) {
    void active.deactivate();
  }
}

function subscribeJson<T>(destination: string, handler: (event: T) => void): () => void {
  const entry: ActiveListener = {
    destination,
    handler: (body) => {
      try {
        handler(JSON.parse(body) as T);
      } catch {
        // ignore malformed frame
      }
    },
    stompSub: null,
  };
  topicListeners.add(entry);
  if (client?.connected) {
    attachSub(entry);
  }
  return () => {
    entry.stompSub?.unsubscribe();
    topicListeners.delete(entry);
  };
}

export function subscribeChannelEvents(
  channelId: string,
  handler: (event: MessageRealtimeEvent) => void,
): () => void {
  return subscribeJson(`/topic/channels/${channelId}`, handler);
}

export function subscribeChannelTyping(
  channelId: string,
  handler: (event: TypingRealtimeEvent) => void,
): () => void {
  return subscribeJson(`/topic/channels/${channelId}/typing`, handler);
}

export function subscribeWorkspacePresence(
  workspaceId: string,
  handler: (event: PresenceRealtimeEvent) => void,
): () => void {
  return subscribeJson(`/topic/workspaces/${workspaceId}/presence`, handler);
}

export function publishChannelMessage(
  channelId: string,
  payload: { clientMsgId: string; body: string; parentId?: string | null },
): boolean {
  if (!client || !client.connected) {
    return false;
  }
  client.publish({
    destination: `/app/channels/${channelId}/messages`,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  return true;
}

export function publishTyping(channelId: string): void {
  if (!client || !client.connected) return;
  client.publish({
    destination: `/app/channels/${channelId}/typing`,
    headers: { "content-type": "application/json" },
    body: "{}",
  });
}

export function setRealtimeIdle(nextIdle: boolean): void {
  if (idleFlag === nextIdle) return;
  idleFlag = nextIdle;
  publishPresenceHeartbeat();
}

export function publishPresenceHeartbeat(): void {
  if (!client || !client.connected) return;
  client.publish({
    destination: "/app/presence/heartbeat",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ idle: idleFlag }),
  });
}

function subscribeState(listener: () => void): () => void {
  stateListeners.add(listener);
  return () => {
    stateListeners.delete(listener);
  };
}

function subscribeEpoch(listener: () => void): () => void {
  epochListeners.add(listener);
  return () => {
    epochListeners.delete(listener);
  };
}

export function useRealtimeStatus(): ConnectionState {
  return useSyncExternalStore(
    subscribeState,
    () => connectionState,
    () => connectionState,
  );
}

export function useRealtimeConnectEpoch(): number {
  return useSyncExternalStore(
    subscribeEpoch,
    () => connectEpoch,
    () => connectEpoch,
  );
}
