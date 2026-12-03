import { Client, type IMessage, type StompSubscription } from "@stomp/stompjs";
import { useSyncExternalStore } from "react";
import type { ChatMessage } from "../../features/chat/messageApi";
import { getAccessToken, refreshAccessToken } from "../api/httpClient";

export type ConnectionState = "disconnected" | "connecting" | "connected";

export interface MessageRealtimeEvent {
  kind: "CREATED" | "EDITED" | "DELETED";
  channelId: string;
  message: ChatMessage;
}

type EventHandler = (event: MessageRealtimeEvent) => void;

interface ActiveListener {
  channelId: string;
  handler: EventHandler;
  stompSub: StompSubscription | null;
}

let client: Client | null = null;
let connectionState: ConnectionState = "disconnected";
const stateListeners = new Set<() => void>();
const channelListeners = new Set<ActiveListener>();

function setConnectionState(next: ConnectionState) {
  if (connectionState === next) return;
  connectionState = next;
  for (const listener of stateListeners) {
    listener();
  }
}

function getWsUrl(): string {
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${window.location.host}/ws`;
}

function attachStompSub(entry: ActiveListener) {
  if (!client || !client.connected) return;
  entry.stompSub?.unsubscribe();
  entry.stompSub = client.subscribe(`/topic/channels/${entry.channelId}`, (frame: IMessage) => {
    try {
      const event = JSON.parse(frame.body) as MessageRealtimeEvent;
      entry.handler(event);
    } catch {
      // ignore malformed frame
    }
  });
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
      for (const entry of channelListeners) {
        attachStompSub(entry);
      }
    },
    onDisconnect: () => {
      setConnectionState("disconnected");
    },
    onWebSocketClose: () => {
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
  for (const entry of channelListeners) {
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

export function subscribeChannelEvents(channelId: string, handler: EventHandler): () => void {
  const entry: ActiveListener = { channelId, handler, stompSub: null };
  channelListeners.add(entry);
  if (client?.connected) {
    attachStompSub(entry);
  }
  return () => {
    entry.stompSub?.unsubscribe();
    channelListeners.delete(entry);
  };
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

function subscribeState(listener: () => void): () => void {
  stateListeners.add(listener);
  return () => {
    stateListeners.delete(listener);
  };
}

function getStateSnapshot(): ConnectionState {
  return connectionState;
}

export function useRealtimeStatus(): ConnectionState {
  return useSyncExternalStore(subscribeState, getStateSnapshot, getStateSnapshot);
}
