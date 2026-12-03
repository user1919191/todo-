export type Protocol = 'openai-chat-completions' | 'openai-responses' | 'anthropic-messages';
export interface ProviderProfile {
  id: string; name: string; protocol: Protocol; baseUrl: string;
  auth: 'bearer' | 'api-key' | 'none'; enabled: boolean; allowHttp: boolean;
  authHeader?:string;
  configured?: boolean; apiKey?: string;
  headers?: Record<string,string>; headersConfigured?: boolean;
}
export interface AgentModel {
  id: string; providerId: string; model: string; label: string;
  temperature?: number; maxTokens?: number; contextBudget: number; timeoutSeconds: number;
  stream?: boolean; parameters?: Record<string,string|number>;
  monthlyTokenBudget?: number; inputPricePerMillion?: number; outputPricePerMillion?: number; monthlyCostBudget?: number;
}
export interface AgentSettings {
  enabled: boolean; alwaysOnTop: boolean; activeModelId: string;
  shortcut?: string; shortcutError?: string;
  providers: ProviderProfile[]; models: AgentModel[];
}
export interface WebhookSettings {
  enabled: boolean; configured?: boolean; url?: string; secret?: string;
  stagger: boolean; version: string;
}
export interface AgentMessage { role: 'user' | 'assistant'; text: string; results?: ToolResult[] }
export interface ToolResult { name: string; operationId: string; data?: any; error?: string; undoToken?: string }
export interface AgentState { messages: AgentMessage[]; running: boolean; model: string; conversationId?:string; requestId?: string; historyError?:string; usage?: {input:number;output:number;estimated?:boolean;cost?:number|null} }
export interface ConversationSummary {
  id:string; title:string; createdAt:string; updatedAt:string; turns:number; inputTokens:number; outputTokens:number;
  cost:number|null; costIncomplete:boolean; estimated:boolean; operations:number;
}
export interface ConversationEntry {
  id:number; requestId:string; userText:string; assistantText:string; providerName:string; model:string; state:string;
  startedAt:string; completedAt:string|null; inputTokens:number; outputTokens:number; usageEstimated:boolean;
  cost:number|null; costEstimated:boolean; results:ToolResult[];
}
export interface ConversationPage {items:ConversationSummary[];total:number;page:number;pageSize:30}
export interface AgentAPI {
  settings(): Promise<AgentSettings>;
  saveSettings(value: AgentSettings): Promise<AgentSettings>;
  testModel(): Promise<string>;
  models(providerId: string): Promise<string[]>;
  webhook(): Promise<WebhookSettings>;
  saveWebhook(value: WebhookSettings): Promise<WebhookSettings>;
  testWebhook(): Promise<string>;
  deliveries(): Promise<any[]>;
  state(): Promise<AgentState>;
  send(text: string, requestId: string): Promise<void>;
  stop(): Promise<void>;
  clear(): Promise<void>;
  newConversation():Promise<void>;
  retryHistorySave():Promise<void>;
  history(page:number):Promise<ConversationPage>;
  historyEntries(id:string,page:number):Promise<{items:ConversationEntry[];total:number;page:number;pageSize:30}>;
  deleteConversation(id:string):Promise<void>;
  openLink(url:string):Promise<void>;
  undo(token: string, requestId: string): Promise<void>;
  confirm(token: string, accept: boolean): Promise<void>;
  openDesktop(target: string, taskId?: string): Promise<void>;
  onDesktop(callback: (target: {target:string;taskId?:string}) => void): () => void;
  toggle(): Promise<void>;
  close(): Promise<void>;
  move(x: number, y: number, end: boolean): Promise<void>;
  onState(callback: (state: AgentState) => void): () => void;
  onChanged(callback: () => void): () => void;
  pomodoro(action: string, input?: any): Promise<any>;
  onPomodoro(callback: (state: any) => void): () => void;
}
declare global { interface Window { agentAPI: AgentAPI } }
