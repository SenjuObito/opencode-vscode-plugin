import { MetricsService } from './recorder.js';

let service: MetricsService | null = null;

export function setMetricsService(instance: MetricsService | null): void {
	service = instance;
}

export function recordMessageSent(): void {
	service?.onMessageSent();
}

export function recordSessionCreated(): void {
	service?.onSessionCreated();
}
