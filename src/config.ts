const env = import.meta.env;

export const APP_NAME = 'AIM';
export const API_URL = (env.VITE_AIM_API_URL as string) || '/api';
const wsScheme = typeof location !== 'undefined' && location.protocol === 'https:' ? 'wss:' : 'ws:';
const defaultGateway = typeof location !== 'undefined' ? `${wsScheme}//${location.host}/gateway` : 'ws://127.0.0.1:5173/gateway';
export const GATEWAY_URL = (env.VITE_AIM_GATEWAY_URL as string) || defaultGateway;
export const BROKER_URL = (env.VITE_AIM_BROKER_URL as string) || '/broker';
// Vite 的 MODE 是环境判断的权威来源：默认 vite build 为 production，开发服务器与 --mode test 等测试构建为非 production。
// 不使用 VITE_AIM_ENV 的默认值推断，避免生产构建读取 .env 里的 development 而误开启开发工具。
export const IS_PRODUCTION = env.MODE === 'production';
export const IS_DEV_TEST_ENV = !IS_PRODUCTION;
export const AIM_ENV = IS_PRODUCTION ? 'production' : ((env.VITE_AIM_ENV as string) || 'development');
export const PLATFORM_ID = 5;
export const ENABLE_DEVTOOLS = IS_DEV_TEST_ENV;
export const APP_VERSION = '0.1.0';
