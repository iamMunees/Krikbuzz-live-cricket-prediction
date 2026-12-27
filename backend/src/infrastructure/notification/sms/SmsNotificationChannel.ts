import type { INotificationChannel } from '../INotificationChannel';
import { getLogger } from '../../observability/logger';

/**
 * SMS notification channel port for future urgent alert extensions.
 */
export class SmsNotificationChannel implements INotificationChannel {
  public readonly type = 'sms' as const;

  async send(target: string, payload: unknown): Promise<void> {
    getLogger().debug({ target, payload }, 'SMS notification queued');
  }
}
