import type { MessageData } from '../../types/aim';
export interface MessageViewProps { message: MessageData; mine: boolean; onRetry?: (m: MessageData) => void; }
