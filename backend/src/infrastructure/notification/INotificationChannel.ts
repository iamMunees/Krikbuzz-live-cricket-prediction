export type NotificationChannelType = 'websocket' | 'push' | 'email' | 'sms';

export interface NotificationMessage {
  channel: NotificationChannelType;
  target: string;
  event: string;
  payload: unknown;
}

export interface INotificationChannel {
  readonly type: NotificationChannelType;
  send(target: string, payload: unknown): Promise<void>;
}
