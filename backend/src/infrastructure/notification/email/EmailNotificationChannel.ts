import type { INotificationChannel } from '../INotificationChannel';
import { getLogger } from '../../observability/logger';

/**
 * Email notification channel port for future digest/alert extensions.
 */
export class EmailNotificationChannel implements INotificationChannel {
  public readonly type = 'email' as const;

  async send(target: string, payload: unknown): Promise<void> {
    getLogger().debug({ target, payload }, 'Email notification queued');
  }
}
