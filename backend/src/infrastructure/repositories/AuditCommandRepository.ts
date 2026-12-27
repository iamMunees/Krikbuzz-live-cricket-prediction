import type { Prisma, PrismaClient } from '@prisma/client';

export interface IAuditCommandRepository {
  recordAction(input: {
    adminUserId: string;
    action: string;
    details?: Record<string, unknown>;
    ipAddress?: string;
  }): Promise<void>;
}

/**
 * Prisma-backed CQRS Command repository storing immutable admin audit logs.
 */
export class AuditCommandRepository implements IAuditCommandRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async recordAction(input: {
    adminUserId: string;
    action: string;
    details?: Record<string, unknown>;
    ipAddress?: string;
  }): Promise<void> {
    await this.prisma.adminAuditLogs.create({
      data: {
        adminUserId: input.adminUserId,
        action: input.action,
        details: (input.details ?? undefined) as Prisma.InputJsonValue | undefined,
        ipAddress: input.ipAddress,
      },
    });
  }
}

/**
 * In-memory audit log repository for unit & integration tests.
 */
export class InMemoryAuditRepository implements IAuditCommandRepository {
  public readonly logs: Array<{
    adminUserId: string;
    action: string;
    details?: Record<string, unknown>;
    ipAddress?: string;
    createdAt: Date;
  }> = [];

  async recordAction(input: {
    adminUserId: string;
    action: string;
    details?: Record<string, unknown>;
    ipAddress?: string;
  }): Promise<void> {
    this.logs.push({ ...input, createdAt: new Date() });
  }
}
