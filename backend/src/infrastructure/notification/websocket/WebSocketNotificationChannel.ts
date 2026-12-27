import type { EventBus } from '../../events/EventBus';
import type { WebSocketHub } from '../../../interfaces/ws/WebSocketHub';
import type { INotificationChannel } from '../INotificationChannel';

/**
 * WebSocket notification channel subscribing to post-commit domain events and forwarding to WebSocketHub.
 */
export class WebSocketNotificationChannel implements INotificationChannel {
  public readonly type = 'websocket' as const;

  constructor(private readonly hub: WebSocketHub) {}

  async send(matchId: string, payload: unknown): Promise<void> {
    if (payload && typeof payload === 'object') {
      this.hub.broadcastRoomEvent(matchId, payload as Record<string, unknown>);
    }
  }

  registerEventHandlers(eventBus: EventBus): void {
    eventBus.subscribeFanout('BallCreated', (event) => {
      this.hub.broadcastBall(event.matchId, event);
    });

    eventBus.subscribeFanout('CommentaryGenerated', (event) => {
      this.hub.broadcastRoomEvent(event.matchId, {
        type: 'commentary',
        seq: event.seq,
        text: event.text,
      });
    });

    eventBus.subscribeFanout('LeaderboardUpdated', (event) => {
      this.hub.broadcastRoomEvent(event.matchId, {
        type: 'leaderboard',
        top: event.top,
      });
    });

    eventBus.subscribeFanout('ChatBroadcast', (event) => {
      this.hub.broadcastRoomEvent(event.matchId, {
        type: 'chat',
        id: event.id,
        user: event.user,
        text: event.text,
        createdAt: event.createdAt,
      });
    });

    eventBus.subscribeFanout('InningsSummaryGenerated', (event) => {
      this.hub.broadcastRoomEvent(event.matchId, {
        type: 'inningsSummary',
        innings: event.innings,
        highlights: event.highlights,
        summaryText: event.summaryText,
      });
    });

    eventBus.subscribeFanout('PredictionDistributionUpdated', (event) => {
      this.hub.broadcastRoomEvent(event.matchId, {
        type: 'predictionDistribution',
        overNumber: event.overNumber,
        total: event.total,
        counts: event.counts,
        percentages: event.percentages,
      });
    });
  }
}
