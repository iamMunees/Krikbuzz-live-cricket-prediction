export interface AiGenerateRequest {
  systemPrompt: string;
  userPrompt: string;
  timeoutMs: number;
  maxTokens?: number;
  temperature?: number;
}

export interface AiGenerateResponse {
  text: string;
  provider: string;
  model: string;
  latencyMs: number;
}

export interface IAIProvider {
  readonly name: string;
  generateText(req: AiGenerateRequest): Promise<AiGenerateResponse>;
}
