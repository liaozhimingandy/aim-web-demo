const env = import.meta.env;

export const APP_NAME = 'AIM';
export const API_URL = (env.VITE_AIM_API_URL as string) || '/api';
const wsScheme = typeof location !== 'undefined' && location.protocol === 'https:' ? 'wss:' : 'ws:';
const defaultGateway = typeof location !== 'undefined' ? `${wsScheme}//${location.host}/gateway` : 'ws://127.0.0.1:5173/gateway';
export const GATEWAY_URL = (env.VITE_AIM_GATEWAY_URL as string) || defaultGateway;
export const BROKER_URL = (env.VITE_AIM_BROKER_URL as string) || '/broker';
export const AIM_ENV = (env.VITE_AIM_ENV as string) || 'development';
export const PLATFORM_ID = 5;
export const ENABLE_DEVTOOLS = AIM_ENV !== 'production' || (env.VITE_AIM_ENABLE_DEVTOOLS as string) === 'true';
export const APP_VERSION = '0.1.0';
