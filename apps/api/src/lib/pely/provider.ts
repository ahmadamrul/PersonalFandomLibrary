// ---------------------------------------------------------------------------
// PELY provider seam — the local assistant, no external AI.
// ---------------------------------------------------------------------------
// AIProvider is the seam a future provider (e.g. an LLM, or LYRA) would
// plug into. Today there is exactly one implementation, LocalProvider:
// it is always available and it renders the structured result the service
// already computed (real library data, never generated text) into the
// reply. Nothing here calls a network, needs an API key, or invents data.

export interface PelyLink {
  label: string;
  href: string;
}

export interface PelyPendingAction {
  actionId: string;
  summary: string;
  /** True when the action is destructive; PELY never proposes those. */
  danger: boolean;
}

export interface PelyResultData {
  content: string;
  links?: PelyLink[];
  pendingAction?: PelyPendingAction | null;
}

export interface PelyContext {
  intent: string;
  entities: Record<string, unknown>;
  data: PelyResultData;
}

export interface AIRequest {
  conversationId: string;
  message: string;
  context: PelyContext;
}

export interface AIResponse {
  content: string;
  links?: PelyLink[];
  intent: string;
  pendingAction?: PelyPendingAction | null;
}

export interface AIProvider {
  readonly name: string;
  isAvailable(): Promise<boolean>;
  generateResponse(request: AIRequest): Promise<AIResponse>;
}

export class LocalProvider implements AIProvider {
  readonly name = 'local';

  async isAvailable(): Promise<boolean> {
    // Local, rule-based, no network and no key — always available.
    return true;
  }

  async generateResponse(request: AIRequest): Promise<AIResponse> {
    // The local provider does not generate text: the service already
    // built the reply from real library rows. Pass it through unchanged
    // so the content the user sees is exactly what the service verified.
    const data = request.context.data;
    return {
      content: data.content,
      links: data.links ?? [],
      intent: request.context.intent,
      pendingAction: data.pendingAction ?? null,
    };
  }
}
