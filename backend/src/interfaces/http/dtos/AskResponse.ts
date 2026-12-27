import type { AskMatchResult } from '../../../application/services/AskMatchApplicationService';

export interface AskResponseDto {
  success: true;
  matchId: string;
  answer: string;
  cached: boolean;
  latencyMs: number;
}

/**
 * Maps AskMatchResult into public AskResponseDto.
 */
export function toAskResponseDto(matchId: string, result: AskMatchResult): AskResponseDto {
  return {
    success: true,
    matchId,
    answer: result.answer,
    cached: result.cached,
    latencyMs: result.latencyMs,
  };
}
